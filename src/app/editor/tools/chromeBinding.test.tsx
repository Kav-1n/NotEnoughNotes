import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine';
import { createActionRegistry } from '@/engine/actions';
import { INPUT_CONFIG } from '@/engine/input/config';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { ServicesProvider, type AppServices } from '../../services';
import { resetSlots } from '../../slots';
import { resetStatusStore } from '../../status';
import { toolbarItems } from '../toolbarItems';

const capturedProps: Record<string, unknown>[] = [];
let mockMounted = true;
const statusListeners = new Set<() => void>();

vi.mock('../mountEngine', () => ({
  mountEngine() {
    return {
      engine: {
        getSnapshot: (topic: string) => {
          if (topic === 'viewport') return { zoom: 1, fitWidth: true, topPt: 0 };
          if (topic === 'tool') return { activeId: 'ballpoint', previousId: null };
          return {
            mounted: mockMounted,
            readOnly: false,
            localEditCount: 0,
            pageUnavailable: false,
          };
        },
        subscribe: (_topic: string, cb: () => void) => {
          statusListeners.add(cb);
          return () => {
            statusListeners.delete(cb);
          };
        },
      } as unknown as Engine,
      runtime: { camera: { zoom: () => 1 }, footer: document.createElement('div') },
      ready: Promise.resolve(),
      close: vi.fn(() => Promise.resolve()),
    };
  },
}));

vi.mock('@/ui/toolbar', () => ({
  EditorChrome: (props: Record<string, unknown>) => {
    capturedProps.push(props);
    return <div data-testid="chrome" />;
  },
}));

const { default: EditorScreen } = await import('../EditorScreen');

const router = {
  navigate: vi.fn(),
} as unknown as Parameters<typeof EditorScreen>[0]['router'];

let handle: TestServicesHandle;
let services: AppServices;

beforeEach(async () => {
  capturedProps.length = 0;
  mockMounted = true;
  statusListeners.clear();
  handle = await createTestServices();
  services = handle.services;
  services.library.accessor.create({ id: 'nb1', title: 'Chrome Prop Test' });
});

afterEach(async () => {
  cleanup();
  resetSlots();
  resetStatusStore();
  vi.clearAllMocks();
  await handle.dispose();
});

describe('B3-fix ruling 6: EditorScreen chrome binding prop mapping', () => {
  it('omits puckCorner when device setting is auto, passes explicit corner when set, and maps longPressMs from INPUT_CONFIG', async () => {
    const { rerender } = render(
      <ServicesProvider services={services}>
        <EditorScreen route={{ kind: 'editor', notebookId: 'nb1' }} router={router} />
      </ServicesProvider>,
    );
    await act(() => Promise.resolve());

    const initial = capturedProps.at(-1);
    expect(initial).toBeDefined();
    expect('puckCorner' in (initial ?? {})).toBe(false);
    expect(initial?.longPressMs).toBe(INPUT_CONFIG.longPressMs.value);
    expect(initial?.focusLongPressMs).toBe(INPUT_CONFIG.longPressMs.value);

    await act(async () => {
      await services.device.set('toolbar.puckCorner', 'bottomRight');
    });
    rerender(
      <ServicesProvider services={services}>
        <EditorScreen route={{ kind: 'editor', notebookId: 'nb1' }} router={router} />
      </ServicesProvider>,
    );
    const updated = capturedProps.at(-1);
    expect(updated?.puckCorner).toBe('bottomRight');
    expect(updated?.longPressMs).toBe(INPUT_CONFIG.longPressMs.value);
    expect(updated?.focusLongPressMs).toBe(INPUT_CONFIG.longPressMs.value);
  });

  it('B3-fix3 ruling 1: toolbarItems emits no tool buttons (and no stub Pen) while mounted is false, then all of them once mounted is true', () => {
    const actions = createActionRegistry();
    const reg = (id: string, title: string, icon: string) =>
      actions.register({
        id,
        group: 'tools',
        title,
        icon,
        enabled: () => true,
        run: () => undefined,
      });
    reg('tool.select:pen', 'Pen', 'pen');
    reg('tool.select:highlighter', 'Highlighter', 'highlighter');
    reg('tool.select:eraser', 'Eraser', 'eraser');
    reg('tool.select:shape', 'Shapes', 'shapes');
    reg('history.undo', 'Undo', 'undo-2');

    const unmounted = toolbarItems(actions, { mounted: false });
    expect(unmounted.items.map((i) => i.slot)).toEqual(['back', 'more']);
    expect(unmounted.more).toEqual([]);

    const mounted = toolbarItems(actions, { mounted: true });
    const slots = mounted.items.map((i) => i.slot);
    expect(slots).toContain('pen');
    expect(slots).toContain('highlighter');
    expect(slots).toContain('eraser');
    expect(slots).toContain('shapes');
    expect(slots).toContain('undo');
  });

  it('B3-fix4 ruling 2: EditorScreen passes status.mounted to toolbarItems (only back/more before mount, all tools in first render after flip)', async () => {
    mockMounted = false;
    const reg = (id: string, title: string, icon: string) =>
      services.actions.register({
        id,
        group: 'tools',
        title,
        icon,
        enabled: () => true,
        run: () => undefined,
      });
    reg('tool.select:pen', 'Pen', 'pen');
    reg('tool.select:highlighter', 'Highlighter', 'highlighter');
    reg('tool.select:eraser', 'Eraser', 'eraser');
    reg('tool.select:shape', 'Shapes', 'shapes');
    reg('history.undo', 'Undo', 'undo-2');

    render(
      <ServicesProvider services={services}>
        <EditorScreen route={{ kind: 'editor', notebookId: 'nb1' }} router={router} />
      </ServicesProvider>,
    );
    await act(() => Promise.resolve());

    const beforeMount = capturedProps.at(-1)?.items as readonly { slot: string }[] | undefined;
    expect(beforeMount?.map((i) => i.slot)).toEqual(['back', 'more']);

    const countBeforeFlip = capturedProps.length;
    act(() => {
      mockMounted = true;
      for (const listener of statusListeners) listener();
    });

    const firstAfterFlip = capturedProps[countBeforeFlip]?.items as
      readonly { slot: string }[] | undefined;
    const slots = firstAfterFlip?.map((i) => i.slot) ?? [];
    expect(slots).toContain('pen');
    expect(slots).toContain('highlighter');
    expect(slots).toContain('eraser');
    expect(slots).toContain('shapes');
    expect(slots).toContain('undo');
  });
});
