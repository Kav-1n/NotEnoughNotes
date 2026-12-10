import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  Engine,
  EngineExtensionContext,
  SelectionSnapshot,
  ToolSettingsSnapshot,
} from '@/engine/types';
import { encodeStroke, INK_ALGORITHM_VERSION, TOOL, type StrokeData } from '@/ink';
import type { PageAccessor } from '@/model';
import { ServicesProvider, type AppServices } from '@/app/services';
import { getActiveToast, resetToasts } from '@/app/status';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import '@/ui/strings/registerEditor';
import {
  closeElementsPopover,
  createElementsExtension,
  ElementsOverlayFill,
  getElementsUiState,
  openElementsPopover,
  resetElementsUiState,
} from './index';
import { OverlayRegion } from '../EditorScreen';
import { ElementsPopover } from './ElementsPopover';

function makeStroke(color = '#191820ff', tool: 1 | 4 | 6 = TOOL.ballpoint): Uint8Array {
  const s: StrokeData = {
    tool,
    style: {
      color,
      width: 2,
      stabiliser: 20,
      dashed: false,
      nibAngle: 'auto',
    },
    algorithmVersion: INK_ALGORITHM_VERSION,
    createdAt: { ms: 1_700_000_000_000, counter: 0 },
    pressureMode: 'none',
    samples: {
      x: new Float64Array([10, 40, 70]),
      y: new Float64Array([10, 30, 50]),
      t: new Float64Array([0, 16, 32]),
    },
  };
  return encodeStroke(s);
}

interface MockEngineEnv {
  readonly engine: Engine;
  readonly ctx: EngineExtensionContext;
  readonly page: Pick<PageAccessor, 'stroke' | 'setStroke' | 'strokeIds'>;
  readonly page2: Pick<PageAccessor, 'stroke' | 'setStroke' | 'strokeIds'>;
  readonly announced: string[];
  setReadOnly(ro: boolean): void;
  setSelection(next: Partial<SelectionSnapshot>): void;
  setActiveColor(hex: string): void;
  setOverlayRect(rect: { left: number; top: number; width: number; height: number }): void;
  setPageAt(
    fn: (pt: { readonly x: number; readonly y: number }) => {
      readonly pageId: string;
      readonly at: { readonly x: number; readonly y: number };
    } | null,
  ): void;
  setCamera(next: { pageId: string; topPt: number; xPt: number; zoom: number }): void;
  readonly setSelectionSpy: ReturnType<typeof vi.fn>;
  readonly editCalls: string[];
  readonly editPages: string[];
  readonly worldEl: HTMLDivElement;
}

function createMockEngineEnv(services: AppServices): MockEngineEnv {
  const strokes1 = new Map<string, Uint8Array>();
  const page: Pick<PageAccessor, 'stroke' | 'setStroke' | 'strokeIds'> = {
    stroke: (id) => strokes1.get(id) ?? null,
    setStroke: (id, bytes) => {
      strokes1.set(id, new Uint8Array(bytes));
    },
    strokeIds: () => [...strokes1.keys()],
  };
  const strokes2 = new Map<string, Uint8Array>();
  const page2: Pick<PageAccessor, 'stroke' | 'setStroke' | 'strokeIds'> = {
    stroke: (id) => strokes2.get(id) ?? null,
    setStroke: (id, bytes) => {
      strokes2.set(id, new Uint8Array(bytes));
    },
    strokeIds: () => [...strokes2.keys()],
  };

  let readOnly = false;
  let statusSnap = {
    mounted: true,
    readOnly,
    localEditCount: 0,
    decodeFailures: 0,
    pageUnavailable: false,
  };
  let selectionSnap: SelectionSnapshot = {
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
  };
  let toolSettingsSnap: ToolSettingsSnapshot = {
    penType: 'ballpoint',
    styles: {
      ballpoint: {
        color: '#9373d1ff',
        width: 2,
        stabiliser: 20,
        dashed: false,
        nibAngle: 'auto',
      },
    },
  };

  const topicListeners = new Map<string, Set<() => void>>();
  const emitTopic = (topic: string): void => {
    for (const cb of [...(topicListeners.get(topic) ?? [])]) cb();
  };

  const engine: Engine = {
    mount: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
    history: {} as Engine['history'],
    subscribe: (topic, cb) => {
      let set = topicListeners.get(topic);
      if (!set) {
        set = new Set();
        topicListeners.set(topic, set);
      }
      set.add(cb);
      return () => {
        set.delete(cb);
      };
    },
    getSnapshot: ((topic: string) => {
      if (topic === 'selection') return selectionSnap;
      if (topic === 'status') return statusSnap;
      if (topic === 'toolSettings') return toolSettingsSnap;
      if (topic === 'page') return pageSnap;
      return {};
    }) as Engine['getSnapshot'],
  };

  const announced: string[] = [];
  const editCalls: string[] = [];
  const editPages: string[] = [];
  const setSelectionSpy = vi.fn();
  const viewportEl = document.createElement('div');
  const worldEl = document.createElement('div');
  const overlayEl = document.createElement('div');
  overlayEl.style.pointerEvents = 'none';
  viewportEl.append(worldEl, overlayEl);
  let overlayRect = { left: 0, top: 0, width: 0, height: 0 };
  overlayEl.getBoundingClientRect = () => ({
    left: overlayRect.left,
    top: overlayRect.top,
    right: overlayRect.left + overlayRect.width,
    bottom: overlayRect.top + overlayRect.height,
    width: overlayRect.width,
    height: overlayRect.height,
    x: overlayRect.left,
    y: overlayRect.top,
    toJSON: () => ({}),
  });
  let cameraState = { pageId: 'p1', topPt: 0, xPt: 0, zoom: 1, fitWidth: true };
  let pageSnap = { index: 0, total: 2, pageId: cameraState.pageId };
  let pageAtImpl: (pt: { readonly x: number; readonly y: number }) => {
    readonly pageId: string;
    readonly at: { readonly x: number; readonly y: number };
  } | null = (pt) => ({ pageId: 'p1', at: { x: pt.x, y: pt.y } });

  const pageMap = new Map([
    ['p1', page],
    ['p2', page2],
  ]);

  const ctx = {
    engine,
    notebookId: 'nb1',
    actions: services.actions,
    model: services.model,
    camera: {
      state: () => cameraState,
    },
    pages: {
      currentId: () => cameraState.pageId,
      record: (id: string) => (pageMap.has(id) ? { id, size: { w: 612, h: 792 } } : null),
      page: (id: string) => pageMap.get(id) ?? null,
      pageAt: (pt: { readonly x: number; readonly y: number }) => pageAtImpl(pt),
      edit: <T,>(pageId: string, label: string, fn: (p: typeof page) => T) => {
        const targetPage = pageMap.get(pageId);
        if (readOnly || !targetPage) return null;
        editCalls.push(label);
        editPages.push(pageId);
        return { value: fn(targetPage) };
      },
    },
    overlay: { element: overlayEl },
    selection: {
      get: () => selectionSnap,
      set: (next: {
        readonly empty: boolean;
        readonly pageId: string | null;
        readonly strokeIds: readonly string[];
        readonly itemIds: readonly string[];
      }) => {
        setSelectionSpy(next);
        selectionSnap = {
          ...selectionSnap,
          ...next,
          hasInk: next.strokeIds.length > 0,
        };
        emitTopic('selection');
      },
      clear: () => undefined,
    },
    ids: services.ids,
    hlc: services.hlc,
    announce: (msg: string) => {
      announced.push(msg);
    },
  } as unknown as EngineExtensionContext;

  return {
    engine,
    ctx,
    page,
    page2,
    announced,
    setReadOnly: (ro) => {
      readOnly = ro;
      statusSnap = { ...statusSnap, readOnly: ro };
      emitTopic('status');
    },
    setSelection: (next) => {
      selectionSnap = { ...selectionSnap, ...next };
      emitTopic('selection');
    },
    setActiveColor: (hex) => {
      toolSettingsSnap = {
        ...toolSettingsSnap,
        styles: {
          ballpoint: {
            color: hex,
            width: 2,
            stabiliser: 20,
            dashed: false,
            nibAngle: 'auto',
          },
        },
      };
      emitTopic('toolSettings');
    },
    setOverlayRect: (rect) => {
      overlayRect = rect;
    },
    setPageAt: (fn) => {
      pageAtImpl = fn;
    },
    setCamera: (next) => {
      cameraState = { ...next, fitWidth: true };
      pageSnap = { index: next.pageId === 'p2' ? 1 : 0, total: 2, pageId: next.pageId };
      emitTopic('page');
    },
    setSelectionSpy,
    editCalls,
    editPages,
    worldEl,
  };
}

let handle: TestServicesHandle;
let services: AppServices;
let env: MockEngineEnv;

beforeEach(async () => {
  resetToasts();
  resetElementsUiState();
  resetOverlayStack();
  handle = await createTestServices();
  services = handle.services;
  env = createMockEngineEnv(services);
});

afterEach(async () => {
  cleanup();
  resetToasts();
  resetElementsUiState();
  resetOverlayStack();
  await handle.dispose();
});

describe('b3e.elements extension & actions (INK-10)', () => {
  it('saves selection with skippedNonInk single toast + Rename action (E3) and stamps in one edit step', async () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    const sId = services.ids.newId();
    env.page.setStroke(sId, makeStroke('#191820ff', TOOL.ballpoint));
    env.setSelection({
      empty: false,
      pageId: 'p1',
      strokeIds: [sId],
      itemIds: ['text-1'],
      hasInk: true,
    });

    const ran = await services.actions.invoke('selection.saveAsElement', {
      screen: 'editor',
      source: 'toolbar',
    });
    expect(ran).toBe(true);
    const list = services.library.accessor.elements.list();
    expect(list).toHaveLength(1);
    const saved = list[0];
    expect(saved).toBeDefined();
    if (!saved) return;
    expect(saved.name).toBe('Element 1');
    // Popover does NOT auto-open (E3)
    expect(getElementsUiState().open).toBe(false);

    // Single toast carries both messages and a Rename action (E3, E9, Nit 11) and does not double-announce (Nit 10)
    expect(env.announced).toHaveLength(0);
    const toast = getActiveToast();
    expect(toast?.message).toContain('Element 1');
    expect(toast?.message).toContain('other items were skipped');
    expect(toast?.action?.label).toBe('Rename');

    // Clicking the toast's Rename action opens the popover with that card's rename field focused
    toast?.action?.onAction();
    expect(getElementsUiState().open).toBe(true);
    expect(getElementsUiState().renamingId).toBe(saved.id);

    // Stamp onto page in one edit step
    const beforeCount = env.page.strokeIds().length;
    const stamped = await services.actions.invoke(
      'elements.stamp',
      { screen: 'editor', source: 'palette' },
      { elementId: saved.id, colorMode: 'active' },
    );
    expect(stamped).toBe(true);
    expect(env.editCalls).toEqual(['elements.stamp']);
    expect(env.page.strokeIds().length).toBe(beforeCount + 1);
    expect(env.setSelectionSpy).toHaveBeenCalled();

    ext.destroy();
  });

  it('blocks saveAsElement and stamp in read-only mode with zero mutations (D4)', async () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    const created = services.library.accessor.elements.create({
      name: 'Star',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    const sId = services.ids.newId();
    env.page.setStroke(sId, makeStroke());
    env.setSelection({
      empty: false,
      pageId: 'p1',
      strokeIds: [sId],
      itemIds: [],
      hasInk: true,
    });
    env.setReadOnly(true);

    const ctx = { screen: 'editor', source: 'toolbar' } as const;
    expect(services.actions.get('selection.saveAsElement')?.enabled(ctx)).toBe(false);
    expect(services.actions.get('elements.stamp')?.enabled(ctx)).toBe(false);

    await services.actions.invoke('selection.saveAsElement', ctx);
    await services.actions.invoke('elements.stamp', ctx, { elementId: created.id });
    expect(services.library.accessor.elements.list()).toHaveLength(1);
    expect(env.editCalls).toHaveLength(0);

    ext.destroy();
  });

  it('stamps at overlay centre on page 2 when opened from toolbar or without point, and at ctx.point when opened from menu (Issue 1)', async () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    const saved = services.library.accessor.elements.create({
      name: 'Logo',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    // Scrolled so viewport top is near bottom of p1 (topPt: 700), while viewport centre (590, 410) is on p2
    env.setOverlayRect({ left: 0, top: 0, width: 1180, height: 820 });
    env.setCamera({ pageId: 'p1', topPt: 700, xPt: 0, zoom: 1 });
    env.setPageAt((pt) => {
      // More button at (1133, 46) sits over p1 top-right; overlay centre (590, 410) sits over p2
      if (pt.y < 100) return { pageId: 'p1', at: { x: 550, y: 720 } };
      return { pageId: 'p2', at: { x: pt.x * 0.5, y: 120 } };
    });

    // Open via toolbar More button (carries button rect point, source: 'toolbar')
    await services.actions.invoke('elements.open', {
      screen: 'editor',
      source: 'toolbar',
      point: { x: 1133, y: 46 },
    });

    const { unmount } = render(
      <ServicesProvider services={services}>
        <OverlayHost />
        <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
      </ServicesProvider>,
    );

    // Tap the card -> must stamp on p2 at overlay centre, NOT p1 under More button
    fireEvent.click(screen.getByRole('button', { name: 'Logo' }));
    expect(env.editPages).toEqual(['p2']);
    expect(env.page2.strokeIds()).toHaveLength(1);
    expect(env.page.strokeIds()).toHaveLength(0);
    unmount();

    // Now open via canvas context menu at (220, 60) -> must honour ctx.point on p1
    await services.actions.invoke('elements.open', {
      screen: 'editor',
      source: 'menu',
      point: { x: 220, y: 60 },
    });
    render(
      <ServicesProvider services={services}>
        <OverlayHost />
        <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
      </ServicesProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: saved.name }));
    expect(env.editPages).toEqual(['p2', 'p1']);
    expect(env.page.strokeIds()).toHaveLength(1);

    ext.destroy();
  });

  it('disables Save, Rename, Move, Delete, and Stamp when lib or target page is read-only (Issue 2)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    const saved = services.library.accessor.elements.create({
      name: 'RO Test',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    const sId = services.ids.newId();
    env.page.setStroke(sId, makeStroke());
    env.setSelection({
      empty: false,
      pageId: 'p1',
      strokeIds: [sId],
      itemIds: [],
      hasInk: true,
    });

    const isRoSpy = vi.spyOn(services.model, 'isReadOnly');
    const ctx = { screen: 'editor', source: 'toolbar' } as const;

    // 1. lib read-only: Save and Stamp actions disabled, AND popover Rename/Move/Delete/Save disabled (N2)
    isRoSpy.mockImplementation((docId) => docId === 'lib');
    expect(services.actions.get('selection.saveAsElement')?.enabled(ctx)).toBe(false);
    expect(services.actions.get('elements.stamp')?.enabled(ctx)).toBe(false);

    act(() => {
      openElementsPopover();
    });
    const { unmount } = render(
      <ServicesProvider services={services}>
        <OverlayHost />
        <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
      </ServicesProvider>,
    );
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save selection' }).disabled).toBe(
      true,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Options for RO Test' }));
    expect(screen.queryByRole('menuitem', { name: 'Stamp' })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Rename…' }).disabled).toBe(
      true,
    );
    expect(screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Move earlier' }).disabled).toBe(
      true,
    );
    expect(screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Move later' }).disabled).toBe(
      true,
    );
    expect(screen.getByRole<HTMLButtonElement>('menuitem', { name: 'Delete' }).disabled).toBe(true);
    unmount();
    closeElementsPopover();

    // 2. target page read-only while notebook & lib writable: Stamp disabled
    isRoSpy.mockImplementation((docId) => docId === 'pg:p1');
    expect(services.actions.get('elements.stamp')?.enabled(ctx)).toBe(false);
    expect(services.actions.get('selection.saveAsElement')?.enabled(ctx)).toBe(true);
    expect(saved.id).toBeTruthy();

    isRoSpy.mockRestore();
    ext.destroy();
  });

  it('disables Add to Elements for a tape-only lasso selection (Issue 3)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    const tapeId = services.ids.newId();
    env.page.setStroke(tapeId, makeStroke('#191820ff', TOOL.tape));
    env.setSelection({
      empty: false,
      pageId: 'p1',
      strokeIds: [tapeId],
      itemIds: [],
      hasInk: true,
    });

    const ctx = { screen: 'editor', source: 'toolbar' } as const;
    expect(services.actions.get('selection.saveAsElement')?.enabled(ctx)).toBe(false);
    ext.destroy();
  });

  it('reorders by one step when order keys tie (Issue 4)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      id: 'W',
      name: 'W',
      order: 'a0',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    services.library.accessor.elements.create({
      id: 'X',
      name: 'X',
      order: 'a1',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    services.library.accessor.elements.create({
      id: 'Y',
      name: 'Y',
      order: 'a1',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    services.library.accessor.elements.create({
      id: 'Z',
      name: 'Z',
      order: 'a2',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    act(() => {
      openElementsPopover();
    });
    render(
      <ServicesProvider services={services}>
        <OverlayHost />
        <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
      </ServicesProvider>,
    );

    // Initial order (ties broken by id): W, X, Y, Z
    expect(services.library.accessor.elements.list().map((e) => e.id)).toEqual([
      'W',
      'X',
      'Y',
      'Z',
    ]);

    // Move Z earlier -> W, X, Z, Y (exactly one step)
    fireEvent.click(screen.getByRole('button', { name: 'Options for Z' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move earlier' }));
    expect(services.library.accessor.elements.list().map((e) => e.id)).toEqual([
      'W',
      'X',
      'Z',
      'Y',
    ]);

    // Move W later -> X, W, Z, Y (exactly one step)
    fireEvent.click(screen.getByRole('button', { name: 'Options for W' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move later' }));
    expect(services.library.accessor.elements.list().map((e) => e.id)).toEqual([
      'X',
      'W',
      'Z',
      'Y',
    ]);

    ext.destroy();
  });

  it('does not stamp on a cancelled dragend, and shows feedback if stamp writes nothing (Issue 5, Nit 13)', async () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    const el = services.library.accessor.elements.create({
      name: 'DragMe',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    act(() => {
      openElementsPopover();
    });
    render(
      <ServicesProvider services={services}>
        <OverlayHost />
        <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
      </ServicesProvider>,
    );

    const card = screen.getByRole('button', { name: 'DragMe' });
    const dragEndEv = new Event('dragend', { bubbles: true });
    Object.defineProperty(dragEndEv, 'clientX', { value: 250 });
    Object.defineProperty(dragEndEv, 'clientY', { value: 300 });
    fireEvent(card, dragEndEv);
    expect(env.editCalls).toHaveLength(0);

    // Nit 13: element whose strokes are all undecodable shows feedback toast when stamped
    const corrupt = services.library.accessor.elements.create({
      name: 'Corrupt',
      bounds: { w: 20, h: 20 },
      strokes: [new Uint8Array([0xff, 0x00, 0x01])],
    });
    await services.actions.invoke(
      'elements.stamp',
      { screen: 'editor', source: 'palette' },
      { elementId: corrupt.id },
    );
    expect(env.editCalls).toHaveLength(0);
    expect(getActiveToast()?.message).toBe('Could not stamp element on this page.');
    expect(el.id).toBeTruthy();

    ext.destroy();
  });

  it('stamps on capture-phase viewport drop targeting .world (sibling of .overlay) and rejects dragover off-page (R1, RC2-3, RC2-4)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    const el = services.library.accessor.elements.create({
      name: 'DropMe',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    // RC2-4: stop propagation on .world so only capture-phase listeners on viewport receive dragover/drop.
    const stopBubble = (e: Event): void => {
      e.stopPropagation();
    };
    env.worldEl.addEventListener('dragover', stopBubble);
    env.worldEl.addEventListener('drop', stopBubble);

    const dt = {
      types: ['application/x-nen-element'],
      dropEffect: 'none',
      getData: (mime: string) => (mime === 'application/x-nen-element' ? el.id : ''),
    };

    // RC2-3: dragover over grey area beside pages (pageAt === null) is NOT accepted and leaves dropEffect 'none'.
    env.setPageAt(() => null);
    const offPageOver = new Event('dragover', { bubbles: true, cancelable: true });
    Object.defineProperty(offPageOver, 'dataTransfer', { value: dt });
    Object.defineProperty(offPageOver, 'clientX', { value: 20 });
    Object.defineProperty(offPageOver, 'clientY', { value: 400 });
    env.worldEl.dispatchEvent(offPageOver);
    expect(offPageOver.defaultPrevented).toBe(false);
    expect(dt.dropEffect).toBe('none');

    // Over a page: capture-phase listener accepts dragover and stamps on drop.
    env.setPageAt((pt) => ({ pageId: 'p2', at: { x: pt.x, y: pt.y } }));
    const overEv = new Event('dragover', { bubbles: true, cancelable: true });
    Object.defineProperty(overEv, 'dataTransfer', { value: dt });
    Object.defineProperty(overEv, 'clientX', { value: 320 });
    Object.defineProperty(overEv, 'clientY', { value: 280 });
    env.worldEl.dispatchEvent(overEv);
    expect(overEv.defaultPrevented).toBe(true);
    expect(dt.dropEffect).toBe('copy');

    const dropEv = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(dropEv, 'dataTransfer', { value: dt });
    Object.defineProperty(dropEv, 'clientX', { value: 320 });
    Object.defineProperty(dropEv, 'clientY', { value: 280 });
    env.worldEl.dispatchEvent(dropEv);

    expect(env.editPages).toEqual(['p2']);
    expect(env.page2.strokeIds()).toHaveLength(1);

    env.worldEl.removeEventListener('dragover', stopBubble);
    env.worldEl.removeEventListener('drop', stopBubble);
    ext.destroy();
  });

  it('dismisses the element save toast when that element is deleted so Delete Undo shows immediately (N1)', async () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    const sId = services.ids.newId();
    env.page.setStroke(sId, makeStroke());
    env.setSelection({
      empty: false,
      pageId: 'p1',
      strokeIds: [sId],
      itemIds: [],
      hasInk: true,
    });

    await services.actions.invoke('selection.saveAsElement', {
      screen: 'editor',
      source: 'toolbar',
    });
    expect(getActiveToast()?.action?.label).toBe('Rename');

    act(() => {
      openElementsPopover();
    });
    render(
      <ServicesProvider services={services}>
        <OverlayHost />
        <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
      </ServicesProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Options for Element 1' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    // Save toast was dismissed, so Delete's Undo toast is immediately active (not queued behind Save)
    expect(getActiveToast()?.action?.label).toBe('Undo');
    expect(getActiveToast()?.message).toContain('Deleted "Element 1"');

    ext.destroy();
  });
});

describe('ElementsOverlayFill lazy loading (B14 vite:preloadError resilience)', () => {
  it('closes cleanly without throwing when dynamic import resolves to undefined', async () => {
    const loader = vi.fn().mockResolvedValue(undefined);
    render(
      <ServicesProvider services={services}>
        <OverlayHost />
        <ElementsOverlayFill
          engine={env.engine}
          notebookId="nb1"
          widthClass="regular"
          hand="right"
          loadModule={loader}
        />
      </ServicesProvider>,
    );

    expect(loader).not.toHaveBeenCalled();

    act(() => {
      openElementsPopover();
    });

    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(1);
      expect(getElementsUiState().open).toBe(false);
    });
  });

  it('closes cleanly without throwing when dynamic import rejects', async () => {
    const loader = vi.fn().mockRejectedValue(new Error('network chunk fail'));
    render(
      <ServicesProvider services={services}>
        <OverlayHost />
        <ElementsOverlayFill
          engine={env.engine}
          notebookId="nb1"
          widthClass="regular"
          hand="right"
          loadModule={loader}
        />
      </ServicesProvider>,
    );

    act(() => {
      openElementsPopover();
    });

    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(1);
      expect(getElementsUiState().open).toBe(false);
    });
  });
});

describe('ElementsPopover UI (Popover / Sheet, CRUD, reorder 2.5.7)', () => {
  it('shows EmptyState when empty, then supports rename, move earlier/later, stamp, and delete', async () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    act(() => {
      openElementsPopover();
    });

    const { rerender } = render(
      <ServicesProvider services={services}>
        <OverlayHost />
        <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
      </ServicesProvider>,
    );

    expect(screen.getByText('No elements yet')).toBeTruthy();

    // Add two elements
    act(() => {
      services.library.accessor.elements.create({
        name: 'First',
        bounds: { w: 40, h: 40 },
        strokes: [makeStroke()],
      });
      services.library.accessor.elements.create({
        name: 'Second',
        bounds: { w: 40, h: 40 },
        strokes: [makeStroke()],
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'First' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Second' })).toBeTruthy();
    });

    // Open menu on Second → Move earlier (WCAG 2.5.7)
    fireEvent.click(screen.getByRole('button', { name: 'Options for Second' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move earlier' }));
    expect(services.library.accessor.elements.list().map((e) => e.name)).toEqual([
      'Second',
      'First',
    ]);

    // Rename Second → Star
    fireEvent.click(screen.getByRole('button', { name: 'Options for Second' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename…' }));
    const input = await screen.findByRole('textbox', { name: 'Rename Element' });
    fireEvent.change(input, { target: { value: 'Star' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(services.library.accessor.elements.list()[0]?.name).toBe('Star');

    // Switch to Active color mode
    fireEvent.click(screen.getByRole('radio', { name: 'Active color' }));
    expect(getElementsUiState().colorMode).toBe('active');

    // Compact width class renders Sheet (2-column grid)
    rerender(
      <ServicesProvider services={services}>
        <OverlayHost />
        <ElementsPopover engine={env.engine} widthClass="compact" hand="right" />
      </ServicesProvider>,
    );
    expect(screen.getByTestId('elements-grid').className).toContain('gridCompact');

    // Delete Star -> shows Undo toast that restores exact record (Nit 14)
    const beforeDelete = services.library.accessor.elements.list()[0];
    expect(beforeDelete?.name).toBe('Star');
    fireEvent.click(screen.getByRole('button', { name: 'Options for Star' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(services.library.accessor.elements.list().map((e) => e.name)).toEqual(['First']);
    const delToast = getActiveToast();
    expect(delToast?.action?.label).toBe('Undo');
    act(() => {
      delToast?.action?.onAction();
    });
    const restored = services.library.accessor.elements.get(beforeDelete?.id ?? '');
    expect(restored?.name).toBe('Star');
    expect(restored?.order).toBe(beforeDelete?.order);
    expect(restored?.createdAt).toEqual(beforeDelete?.createdAt);
    expect(restored?.strokes).toEqual(beforeDelete?.strokes);
    // Delete again to proceed with First stamp
    fireEvent.click(screen.getByRole('button', { name: 'Options for Star' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(services.library.accessor.elements.list().map((e) => e.name)).toEqual(['First']);

    // 1-tap stamp First closes popover
    fireEvent.click(screen.getByRole('button', { name: 'First' }));
    expect(getElementsUiState().open).toBe(false);
    expect(env.editCalls).toEqual(['elements.stamp']);

    closeElementsPopover();
    ext.destroy();
  });

  it('portals the card options menu inside the Sheet dialog below 507 pt, clamps with the 20 pt edge band, flips upward, and returns focus on Escape (RC3-1)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Compact Card',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    const origW = window.innerWidth;
    const origH = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 667 });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="compact" hand="right" />
        </ServicesProvider>,
      );

      const dialog = screen.getByRole('dialog', { name: 'Elements' });
      expect(dialog.getAttribute('aria-modal')).toBe('true');

      const optBtn = screen.getByRole('button', { name: 'Options for Compact Card' });
      vi.spyOn(optBtn, 'getBoundingClientRect').mockReturnValue({
        x: 240,
        y: 590,
        left: 240,
        top: 590,
        right: 284,
        bottom: 634,
        width: 44,
        height: 44,
        toJSON: () => ({}),
      });
      optBtn.focus();
      fireEvent.click(optBtn);

      const menu = screen.getByRole('menu', { name: 'Options for Compact Card' });
      // Must live inside the Sheet's aria-modal dialog (above the scrim, reachable by touch & VoiceOver)
      expect(dialog.contains(menu)).toBe(true);

      const menuFloat = menu.closest<HTMLElement>('[style]');
      expect(menuFloat).not.toBeNull();
      const left = Number.parseFloat(menuFloat?.style.insetInlineStart ?? 'NaN');
      const top = Number.parseFloat(menuFloat?.style.insetBlockStart ?? 'NaN');
      // 20 pt edge band on 320 pt viewport (with 256 px default/measured width -> left <= 44, >= 20)
      expect(left).toBeGreaterThanOrEqual(20);
      expect(left).toBeLessThanOrEqual(320 - 20);
      // Trigger is near bottom (top 590, bottom 634 on 667 height), so menu flips above the trigger
      expect(top).toBeLessThan(590);
      expect(top).toBeGreaterThanOrEqual(20);

      // Escape closes the menu (not the Sheet) and returns focus to the options trigger
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('menu', { name: 'Options for Compact Card' })).toBeNull();
      expect(screen.getByRole('dialog', { name: 'Elements' })).toBeTruthy();
      expect(document.activeElement).toBe(optBtn);

      unmount();
      closeElementsPopover();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH });
      ext.destroy();
    }
  });

  it('dismisses pending B3e save toasts and scrolls the rename field into view when opened (RC4-1)', async () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    const sId = services.ids.newId();
    env.page.setStroke(sId, makeStroke());
    env.setSelection({
      empty: false,
      pageId: 'p1',
      strokeIds: [sId],
      itemIds: [],
      bounds: { x: 10, y: 10, w: 30, h: 30 },
      hasInk: true,
    });
    await services.actions.invoke('selection.saveAsElement', {
      screen: 'editor',
      source: 'toolbar',
    });
    await services.actions.invoke('selection.saveAsElement', {
      screen: 'editor',
      source: 'toolbar',
    });
    expect(getActiveToast()?.action?.label).toBe('Rename');

    const scrollSpy = vi.fn();
    const origDesc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      writable: true,
      value: scrollSpy,
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="compact" hand="right" />
        </ServicesProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Options for Element 1' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Rename…' }));

      // Pending save toasts for Element 1 & Element 2 are dismissed immediately
      expect(getActiveToast()).toBeNull();

      // Wait for rAF focus + scrollIntoView
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
      });
      const input = screen.getByRole('textbox', { name: 'Rename Element' });
      expect(document.activeElement).toBe(input);
      expect(scrollSpy).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });

      unmount();
      closeElementsPopover();
    } finally {
      if (origDesc !== undefined) {
        Object.defineProperty(Element.prototype, 'scrollIntoView', origDesc);
      } else {
        Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
      }
      ext.destroy();
    }
  });

  it('closes the card options menu on window resize and when switching between Popover and Sheet (RC4-2)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Resize Card',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    try {
      openElementsPopover();
      const { rerender, unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
        </ServicesProvider>,
      );

      // 1. Window resize closes the open card menu
      fireEvent.click(screen.getByRole('button', { name: 'Options for Resize Card' }));
      expect(screen.getByRole('menu', { name: 'Options for Resize Card' })).toBeTruthy();
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      expect(screen.queryByRole('menu', { name: 'Options for Resize Card' })).toBeNull();

      // 2. Switching widthClass from Popover (regular) to Sheet (compact) closes the card menu
      fireEvent.click(screen.getByRole('button', { name: 'Options for Resize Card' }));
      expect(screen.getByRole('menu', { name: 'Options for Resize Card' })).toBeTruthy();
      rerender(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="compact" hand="right" />
        </ServicesProvider>,
      );
      expect(screen.queryByRole('menu', { name: 'Options for Resize Card' })).toBeNull();

      unmount();
      closeElementsPopover();
    } finally {
      ext.destroy();
    }
  });

  it('registers an Escape owner while renaming so Escape cancels only the rename, and returns focus to the options trigger on Escape and Enter (RC4-3)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Original Name',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    const escapeOwners: (() => boolean)[] = [];
    const regSpy = vi.spyOn(services.keymap, 'registerEscapeOwner').mockImplementation((owns) => {
      escapeOwners.push(owns);
      return () => {
        const idx = escapeOwners.indexOf(owns);
        if (idx !== -1) escapeOwners.splice(idx, 1);
      };
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
        </ServicesProvider>,
      );

      // 1. Open rename -> Escape owner is active; Escape cancels only the rename, keeps popover open, focuses "…"
      fireEvent.click(screen.getByRole('button', { name: 'Options for Original Name' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Rename…' }));
      expect(regSpy).toHaveBeenCalledTimes(1);
      expect(escapeOwners.some((fn) => fn())).toBe(true);

      const input1 = screen.getByRole('textbox', { name: 'Rename Element' });
      fireEvent.change(input1, { target: { value: 'Discarded Draft' } });
      fireEvent.keyDown(input1, { key: 'Escape' });

      expect(screen.queryByRole('textbox', { name: 'Rename Element' })).toBeNull();
      expect(screen.getByRole('dialog', { name: 'Elements' })).toBeTruthy();
      expect(services.library.accessor.elements.list()[0]?.name).toBe('Original Name');
      expect(escapeOwners).toHaveLength(0);
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Options for Original Name' }),
      );

      // 2. Open rename -> Enter commits new name and returns focus to "…" (not document.body)
      fireEvent.click(screen.getByRole('button', { name: 'Options for Original Name' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Rename…' }));
      const input2 = screen.getByRole('textbox', { name: 'Rename Element' });
      fireEvent.change(input2, { target: { value: 'Saved Name' } });
      fireEvent.keyDown(input2, { key: 'Enter' });

      expect(screen.queryByRole('textbox', { name: 'Rename Element' })).toBeNull();
      expect(services.library.accessor.elements.list()[0]?.name).toBe('Saved Name');
      expect(document.activeElement).toBe(
        screen.getByRole('button', { name: 'Options for Saved Name' }),
      );

      unmount();
      closeElementsPopover();
    } finally {
      regSpy.mockRestore();
      ext.destroy();
    }
  });

  it('closes the card options menu on pointerdown outside it in the popover and returns focus to the options trigger (RC4-4)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Tap Outside Card',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
        </ServicesProvider>,
      );

      const optBtn = screen.getByRole('button', { name: 'Options for Tap Outside Card' });
      optBtn.focus();
      fireEvent.click(optBtn);
      expect(screen.getByRole('menu', { name: 'Options for Tap Outside Card' })).toBeTruthy();

      // Tap on the popover header title outside the menu -> defaultPrevented (T11a Issue 4)
      const title = screen.getByRole('heading', { name: 'Elements' });
      const pdEv = new Event('pointerdown', { bubbles: true, cancelable: true });
      act(() => {
        title.dispatchEvent(pdEv);
      });
      expect(pdEv.defaultPrevented).toBe(true);

      expect(screen.queryByRole('menu', { name: 'Options for Tap Outside Card' })).toBeNull();
      expect(screen.getByRole('dialog', { name: 'Elements' })).toBeTruthy();
      expect(document.activeElement).toBe(optBtn);

      unmount();
      closeElementsPopover();
    } finally {
      ext.destroy();
    }
  });

  it('swallows the click following an outside pointerdown inside the dialog once, and clears on keydown (T11a Issue 1)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Card One',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    services.library.accessor.elements.create({
      name: 'Card Two',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
        </ServicesProvider>,
      );

      // 1. Tap Card Two while Card One's menu is open -> closes menu only, does NOT stamp Card Two
      fireEvent.click(screen.getByRole('button', { name: 'Options for Card One' }));
      expect(screen.getByRole('menu', { name: 'Options for Card One' })).toBeTruthy();
      const cardTwoBtn = screen.getByRole('button', { name: 'Card Two' });
      fireEvent.pointerDown(cardTwoBtn);
      fireEvent.click(cardTwoBtn);
      expect(screen.queryByRole('menu', { name: 'Options for Card One' })).toBeNull();
      expect(screen.getByRole('dialog', { name: 'Elements' })).toBeTruthy();
      expect(env.editCalls).toEqual([]);

      // 2. Re-open menu, outside pointerdown + keydown clears suppressor so subsequent click DOES work
      fireEvent.click(screen.getByRole('button', { name: 'Options for Card One' }));
      fireEvent.pointerDown(screen.getByRole('heading', { name: 'Elements' }));
      fireEvent.keyDown(document, { key: 'Tab' });
      fireEvent.click(cardTwoBtn);
      expect(env.editCalls).toEqual(['elements.stamp']);

      unmount();
      closeElementsPopover();
    } finally {
      ext.destroy();
    }
  });

  it('clears the click suppressor on pointercancel (T11a fix1 issue 1, X1)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Card One',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    services.library.accessor.elements.create({
      name: 'Card Two',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
        </ServicesProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Options for Card One' }));
      const heading = screen.getByRole('heading', { name: 'Elements' });
      fireEvent.pointerDown(heading);
      fireEvent.pointerCancel(heading);
      fireEvent.click(screen.getByRole('button', { name: 'Card Two' }));
      expect(env.editCalls).toEqual(['elements.stamp']);

      unmount();
      closeElementsPopover();
    } finally {
      ext.destroy();
    }
  });

  it('clears the click suppressor on the next pointerdown (T11a fix1 issue 1, X2)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Card One',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    services.library.accessor.elements.create({
      name: 'Card Two',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
        </ServicesProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Options for Card One' }));
      fireEvent.pointerDown(screen.getByRole('heading', { name: 'Elements' }));
      const cardTwoBtn = screen.getByRole('button', { name: 'Card Two' });
      fireEvent.pointerDown(cardTwoBtn);
      fireEvent.click(cardTwoBtn);
      expect(env.editCalls).toEqual(['elements.stamp']);

      unmount();
      closeElementsPopover();
    } finally {
      ext.destroy();
    }
  });

  it('clears the click suppressor on unmount (T11a fix1 issue 1, X3)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Card One',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
        </ServicesProvider>,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Options for Card One' }));
      fireEvent.pointerDown(screen.getByRole('heading', { name: 'Elements' }));
      unmount();

      const clickEv = new MouseEvent('click', { bubbles: true, cancelable: true });
      document.body.dispatchEvent(clickEv);
      expect(clickEv.defaultPrevented).toBe(false);

      closeElementsPopover();
    } finally {
      ext.destroy();
    }
  });

  it('clears an unclaimed click suppressor after the arming pointerup timeout, while still swallowing a click inside the window (T11a fix1 issue 4)', () => {
    vi.useFakeTimers();
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Card One',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    services.library.accessor.elements.create({
      name: 'Card Two',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
        </ServicesProvider>,
      );

      // 1. Inside the timeout window after pointerdown + pointerup: click is still swallowed once
      fireEvent.click(screen.getByRole('button', { name: 'Options for Card One' }));
      const cardTwoBtn = screen.getByRole('button', { name: 'Card Two' });
      fireEvent.pointerDown(cardTwoBtn, { pointerId: 7 });
      fireEvent.pointerUp(cardTwoBtn, { pointerId: 7 });
      vi.advanceTimersByTime(200);
      act(() => {
        cardTwoBtn.click();
      });
      expect(env.editCalls).toEqual([]);
      expect(screen.getByRole('dialog', { name: 'Elements' })).toBeTruthy();

      // 2. Past the timeout after pointerdown + pointerup with no click: element.click() acts
      fireEvent.click(screen.getByRole('button', { name: 'Options for Card One' }));
      const heading = screen.getByRole('heading', { name: 'Elements' });
      fireEvent.pointerDown(heading, { pointerId: 9 });
      fireEvent.pointerUp(heading, { pointerId: 9 });
      vi.advanceTimersByTime(1_050);
      act(() => {
        cardTwoBtn.click();
      });
      expect(env.editCalls).toEqual(['elements.stamp']);

      unmount();
      closeElementsPopover();
    } finally {
      vi.useRealTimers();
      ext.destroy();
    }
  });

  it('starts the click suppressor timeout only on the arming pointerId pointerup, not at arming or on another pointerId (T11a fix2 N1)', () => {
    vi.useFakeTimers();
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Card One',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });
    services.library.accessor.elements.create({
      name: 'Card Two',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
        </ServicesProvider>,
      );

      // 1. With Card One's menu open, pointerDown on Card Two with pointerId 7, advance 1500 ms (slow press)
      fireEvent.click(screen.getByRole('button', { name: 'Options for Card One' }));
      const cardTwoBtn = screen.getByRole('button', { name: 'Card Two' });
      fireEvent.pointerDown(cardTwoBtn, { pointerId: 7 });
      vi.advanceTimersByTime(1_500);

      // 2. Unrelated pointerId 8 lifts (e.g. a finger that was already down), advance 1050 ms
      fireEvent.pointerUp(cardTwoBtn, { pointerId: 8 });
      vi.advanceTimersByTime(1_050);

      // 3. Arming pointerId 7 lifts, advance 200 ms, click Card Two: still swallowed once
      fireEvent.pointerUp(cardTwoBtn, { pointerId: 7 });
      vi.advanceTimersByTime(200);
      act(() => {
        cardTwoBtn.click();
      });
      expect(env.editCalls).toEqual([]);
      expect(screen.getByRole('dialog', { name: 'Elements' })).toBeTruthy();

      unmount();
      closeElementsPopover();
    } finally {
      vi.useRealTimers();
      ext.destroy();
    }
  });

  it('positions ElementsPopover with width={340} so a 507 pt viewport keeps the 20 pt right edge band (T11a Issue 5)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    const origW = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 507 });

    try {
      openElementsPopover({ anchorPoint: { x: 490, y: 40 } });
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <ElementsPopover engine={env.engine} widthClass="medium" hand="right" />
        </ServicesProvider>,
      );

      // 507 - 20 (edgeBand) - 340 = 147px (default 320 would give 167px, leaving 0 pt right band)
      const dialog = screen.getByRole('dialog', { name: 'Elements' });
      expect(dialog.style.insetInlineStart).toBe('147px');

      unmount();
      closeElementsPopover();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origW });
      ext.destroy();
    }
  });

  it('portals the non-modal card options menu inside the enclosing landmark with the menu name announced once (T12 d4d-contrast:427)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Landmark Card',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <OverlayRegion label="Additional options">
            <ElementsPopover engine={env.engine} widthClass="regular" hand="right" />
          </OverlayRegion>
        </ServicesProvider>,
      );

      const trigger = screen.getByRole('button', { name: 'Options for Landmark Card' });
      trigger.focus();
      fireEvent.click(trigger);

      const landmark = screen.getByRole('region', { name: 'Additional options' });
      const menus = screen.getAllByRole('menu', { name: 'Options for Landmark Card' });
      expect(menus).toHaveLength(1);
      const [menu] = menus;
      if (!menu) throw new Error('Expected Options for Landmark Card menu');
      expect(landmark.contains(menu)).toBe(true);
      expect(menu.closest('[role="region"], main, aside, nav, header, footer')).toBe(landmark);
      expect(screen.queryAllByRole('region', { name: 'Options for Landmark Card' })).toHaveLength(
        0,
      );

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('menu', { name: 'Options for Landmark Card' })).toBeNull();
      expect(document.activeElement).toBe(trigger);

      unmount();
      closeElementsPopover();
    } finally {
      ext.destroy();
    }
  });

  it('sets data-sheet-menu-open while the compact Elements card menu is open and clears it on close (Q2d C4)', () => {
    const ext = createElementsExtension(env.ctx, { library: services.library.accessor });
    services.library.accessor.elements.create({
      name: 'Sheet Menu Card',
      bounds: { w: 40, h: 40 },
      strokes: [makeStroke()],
    });

    try {
      openElementsPopover();
      const { unmount } = render(
        <ServicesProvider services={services}>
          <OverlayHost />
          <OverlayRegion label="Additional options">
            <ElementsPopover engine={env.engine} widthClass="compact" hand="right" />
          </OverlayRegion>
        </ServicesProvider>,
      );

      expect(document.documentElement.getAttribute('data-sheet-menu-open')).toBeNull();
      const trigger = screen.getByRole('button', { name: 'Options for Sheet Menu Card' });
      trigger.focus();
      fireEvent.click(trigger);

      expect(screen.getByRole('menu', { name: 'Options for Sheet Menu Card' })).toBeTruthy();
      expect(document.documentElement.getAttribute('data-sheet-menu-open')).toBe('true');

      fireEvent.keyDown(document, { key: 'Escape' });
      expect(screen.queryByRole('menu', { name: 'Options for Sheet Menu Card' })).toBeNull();
      expect(document.documentElement.getAttribute('data-sheet-menu-open')).toBeNull();

      unmount();
      closeElementsPopover();
    } finally {
      ext.destroy();
    }
  });
});
