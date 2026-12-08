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
import { ElementsPopover } from './ElementsPopover';

function makeStroke(color = '#191820ff', tool: 1 | 4 = TOOL.ballpoint): Uint8Array {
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
  readonly announced: string[];
  setReadOnly(ro: boolean): void;
  setSelection(next: Partial<SelectionSnapshot>): void;
  setActiveColor(hex: string): void;
  readonly setSelectionSpy: ReturnType<typeof vi.fn>;
  readonly editCalls: string[];
}

function createMockEngineEnv(services: AppServices): MockEngineEnv {
  const strokes = new Map<string, Uint8Array>();
  const page: Pick<PageAccessor, 'stroke' | 'setStroke' | 'strokeIds'> = {
    stroke: (id) => strokes.get(id) ?? null,
    setStroke: (id, bytes) => {
      strokes.set(id, new Uint8Array(bytes));
    },
    strokeIds: () => [...strokes.keys()],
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
      return {};
    }) as Engine['getSnapshot'],
  };

  const announced: string[] = [];
  const editCalls: string[] = [];
  const setSelectionSpy = vi.fn();
  const overlayEl = document.createElement('div');

  const ctx = {
    engine,
    notebookId: 'nb1',
    actions: services.actions,
    camera: {
      state: () => ({ pageId: 'p1', topPt: 0, xPt: 0, zoom: 1, fitWidth: true }),
    },
    pages: {
      currentId: () => 'p1',
      record: (id: string) => (id === 'p1' ? { id: 'p1', size: { w: 612, h: 792 } } : null),
      page: (id: string) => (id === 'p1' ? page : null),
      pageAt: (pt: { readonly x: number; readonly y: number }) => ({
        pageId: 'p1',
        at: { x: pt.x, y: pt.y },
      }),
      edit: <T,>(pageId: string, label: string, fn: (p: typeof page) => T) => {
        if (readOnly || pageId !== 'p1') return null;
        editCalls.push(label);
        return { value: fn(page) };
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
    setSelectionSpy,
    editCalls,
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

    // Single toast carries both messages and a Rename action (E3, E9)
    const toast = getActiveToast();
    expect(toast?.message).toContain('Element 1');
    expect(toast?.message).toContain('text boxes and images were skipped');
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

    // Delete Star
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
});
