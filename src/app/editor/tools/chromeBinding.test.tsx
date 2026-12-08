import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine';
import { INPUT_CONFIG } from '@/engine/input/config';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { ServicesProvider, type AppServices } from '../../services';
import { resetSlots } from '../../slots';
import { resetStatusStore } from '../../status';

const capturedProps: Record<string, unknown>[] = [];

vi.mock('../mountEngine', () => ({
  mountEngine() {
    return {
      engine: {
        getSnapshot: (topic: string) => {
          if (topic === 'viewport') return { zoom: 1, fitWidth: true, topPt: 0 };
          if (topic === 'tool') return { activeId: 'ballpoint', previousId: null };
          return { mounted: true, readOnly: false, localEditCount: 0, pageUnavailable: false };
        },
        subscribe: () => () => undefined,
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
});
