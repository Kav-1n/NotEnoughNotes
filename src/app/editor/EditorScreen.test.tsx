import { StrictMode, type ReactNode } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import '@/ui/strings/registerEditor';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '@/engine';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { ServicesProvider, type AppServices } from '../services';
import { registerSlotFill, resetSlots } from '../slots';
import { resetStatusStore, statusStore } from '../status';

interface FakeSession {
  engine: Engine;
  runtime: {
    camera: { zoom(): number };
    footer: HTMLElement;
    pages: { scrollToPage: ReturnType<typeof vi.fn> };
  };
  ready: Promise<void>;
  close: ReturnType<typeof vi.fn>;
}

const sessions: FakeSession[] = [];
const mountCalls: Record<string, unknown>[] = [];
let pageUnavailable = false;
let closeResult: () => Promise<void> = () => Promise.resolve();
let readyResult: () => Promise<void> = () => Promise.resolve();
let engineMounted = true;
let toolStyles: Record<string, unknown> = { ballpoint: {} };
const engineListeners = new Map<string, Set<() => void>>();

vi.mock('./mountEngine', () => ({
  mountEngine(options: Record<string, unknown>) {
    mountCalls.push(options);
    const session: FakeSession = {
      engine: {
        getSnapshot: (topic: string) =>
          topic === 'viewport'
            ? { zoom: 1.5, fitWidth: true, topPt: 0 }
            : topic === 'toolSettings'
              ? { styles: toolStyles }
              : { mounted: engineMounted, readOnly: false, localEditCount: 0, pageUnavailable },
        subscribe: (topic: string, listener: () => void) => {
          const listeners = engineListeners.get(topic) ?? new Set<() => void>();
          engineListeners.set(topic, listeners);
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      } as unknown as Engine,
      runtime: {
        camera: { zoom: () => 1.5 },
        footer: document.createElement('div'),
        pages: { scrollToPage: vi.fn() },
      },
      ready: readyResult(),
      close: vi.fn(() => closeResult()),
    };
    sessions.push(session);
    return session;
  },
}));

vi.mock('@/ui/toolbar', () => ({
  EditorChrome: (props: {
    syncState?: string;
    syncSlot?: (presentation: 'chipShort') => ReactNode;
    statusRow?: ReactNode;
    puckAccessory?: ReactNode;
    pageIndicator?: ReactNode;
  }) => (
    <div data-testid="chrome" data-sync={props.syncState}>
      {props.syncSlot?.('chipShort')}
      {props.statusRow}
      {props.puckAccessory}
      {props.pageIndicator}
    </div>
  ),
}));

const { default: EditorScreen } = await import('./EditorScreen');

const navigate = vi.fn();
const router = {
  navigate,
} as unknown as Parameters<typeof EditorScreen>[0]['router'];
let handle: TestServicesHandle;
let services: AppServices;

beforeEach(async () => {
  sessions.length = 0;
  mountCalls.length = 0;
  pageUnavailable = false;
  closeResult = () => Promise.resolve();
  readyResult = () => Promise.resolve();
  engineMounted = true;
  toolStyles = { ballpoint: {} };
  engineListeners.clear();
  handle = await createTestServices();
  services = handle.services;
  services.library.accessor.create({ id: 'nb1', title: 'Geometry' });
});

afterEach(async () => {
  cleanup();
  resetSlots();
  resetStatusStore();
  vi.clearAllMocks();
  await handle.dispose();
});

function screenFor(pageId?: string) {
  return (
    <ServicesProvider services={services}>
      <EditorScreen
        route={{ kind: 'editor', notebookId: 'nb1', ...(pageId && { pageId }) }}
        router={router}
      />
    </ServicesProvider>
  );
}

describe('EditorScreen', () => {
  it('passes the ?page= route value to the engine mount', async () => {
    render(screenFor('pg-7'));
    await act(() => Promise.resolve());
    expect(mountCalls).toHaveLength(1);
    expect(mountCalls[0]).toMatchObject({ notebookId: 'nb1', pageId: 'pg-7' });
  });

  it('scrolls the mounted engine on a ?page= change in the same notebook instead of remounting (B1b-fix ruling 13)', async () => {
    let open = (): void => undefined;
    readyResult = () =>
      new Promise<void>((resolve) => {
        open = resolve;
      });
    const view = render(screenFor('pg-1'));
    await act(() => Promise.resolve());
    view.rerender(screenFor('pg-2'));
    await act(() => Promise.resolve());
    const scroll = sessions[0]?.runtime.pages.scrollToPage;
    // There is no layout to scroll before the engine has mounted: the change waits for it.
    expect(scroll).not.toHaveBeenCalled();
    await act(async () => {
      open();
      await Promise.resolve();
    });
    expect(scroll).toHaveBeenCalledWith('pg-2', { smooth: true });
    view.rerender(screenFor());
    await act(() => Promise.resolve());
    view.rerender(screenFor('pg-1'));
    await act(() => Promise.resolve());
    expect(scroll?.mock.calls).toEqual([
      ['pg-2', { smooth: true }],
      ['pg-1', { smooth: true }],
    ]);
    expect(mountCalls).toHaveLength(1);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.close).not.toHaveBeenCalled();
  });

  it('closes the first session and mounts a second one under StrictMode, then closes on unmount', async () => {
    const view = render(<StrictMode>{screenFor()}</StrictMode>);
    await act(() => Promise.resolve());
    expect(sessions).toHaveLength(2);
    expect(sessions[0]?.close).toHaveBeenCalledTimes(1);
    expect(sessions[1]?.close).not.toHaveBeenCalled();
    view.unmount();
    expect(sessions[1]?.close).toHaveBeenCalledTimes(1);
  });

  it('forwards the sync state to the chrome and updates it', async () => {
    render(screenFor());
    await act(() => Promise.resolve());
    expect(screen.getByTestId('chrome').dataset.sync).toBe('off');
    act(() => {
      statusStore.getState().setSyncState('error');
    });
    expect(screen.getByTestId('chrome').dataset.sync).toBe('error');
  });

  it('renders every B1b slot with the engine and notebook id, and the footer into the engine footer', async () => {
    const seen: string[] = [];
    for (const name of [
      'editor.dockedPane',
      'editor.puckAccessory',
      'editor.pageIndicator',
      'editor.overlay',
      'editor.columnFooter',
    ] as const) {
      registerSlotFill(name, {
        id: `test-${name}`,
        Component: (props: { engine: Engine; notebookId: string }) => {
          seen.push(`${name}:${props.notebookId}:${String(props.engine === sessions[0]?.engine)}`);
          return <span data-testid={name} />;
        },
      });
    }
    registerSlotFill('editor.documentPill.sync', {
      id: 'test-sync',
      Component: () => <span data-testid="sync-fill" />,
    });
    registerSlotFill('editor.more.statusRow', {
      id: 'test-status',
      Component: () => <span data-testid="status-fill" />,
    });
    render(screenFor());
    await act(() => Promise.resolve());
    for (const name of [
      'editor.dockedPane',
      'editor.puckAccessory',
      'editor.pageIndicator',
      'editor.overlay',
      'editor.columnFooter',
    ]) {
      expect(seen).toContain(`${name}:nb1:true`);
    }
    expect(screen.getByTestId('sync-fill')).toBeTruthy();
    expect(screen.getByTestId('status-fill')).toBeTruthy();
    expect(screen.getByRole('main').contains(screen.getByTestId('editor.dockedPane'))).toBe(true);
    expect(
      sessions[0]?.runtime.footer.querySelector('[data-testid="editor.columnFooter"]'),
    ).not.toBeNull();
  });

  it('shows a notice when input was refused because a page did not open', async () => {
    pageUnavailable = true;
    render(screenFor());
    await act(() => Promise.resolve());
    expect(screen.getByText("This page can't be written on yet")).toBeTruthy();
  });

  it('discards in-flight ink when another tab purges the notebook, but keeps it on a trash', async () => {
    const lib = services.library.accessor;
    render(screenFor());
    await act(() => Promise.resolve());
    act(() => {
      lib.trash({ kind: 'notebook', id: 'nb1' } as never);
    });
    await act(() => Promise.resolve());
    expect(sessions[0]?.close).toHaveBeenCalledWith(false, false);
    cleanup();
    sessions.length = 0;
    lib.create({ id: 'nb2', title: 'Other' });
    lib.trash({ kind: 'notebook', id: 'nb2' } as never);
    lib.markPurged({ kind: 'notebook', id: 'nb2' } as never);
    const purged = lib.notebooks.get('nb2');
    lib.restore({ kind: 'notebook', id: 'nb1' } as never);
    render(screenFor());
    await act(() => Promise.resolve());
    vi.spyOn(lib.notebooks, 'get').mockImplementation((id) => (id === 'nb1' ? purged : null));
    act(() => {
      lib.touchModified('nb1');
    });
    await act(() => Promise.resolve());
    expect(sessions[0]?.close).toHaveBeenCalledWith(false, true);
  });

  it('removes the saved view and leaves only after the session has closed (B1b-fix ruling 9)', async () => {
    const view = { pageId: 'pg-a', zoom: 2, topPt: 120, openedAt: 1, fitWidth: false };
    await services.device.set('editor.lastView', { nb1: view, nb9: view });
    let release = (): void => undefined;
    closeResult = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });
    render(screenFor());
    await act(() => Promise.resolve());
    const set = vi.spyOn(services.device, 'set');
    act(() => {
      services.library.accessor.trash({ kind: 'notebook', id: 'nb1' } as never);
    });
    await act(() => Promise.resolve());
    expect(sessions[0]?.close).toHaveBeenCalledWith(false, false);
    expect(set).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    await act(async () => {
      release();
      await Promise.resolve();
    });
    expect(set).toHaveBeenCalledWith('editor.lastView', { nb9: view });
    expect(navigate).toHaveBeenCalledWith({ kind: 'library' }, { replace: true });
    expect(services.device.get('editor.lastView')).toEqual({ nb9: view });
  });

  it('mounts slot fills only once the engine reports mounted (B1b-fix ruling 10)', async () => {
    engineMounted = false;
    let open = (): void => undefined;
    readyResult = () =>
      new Promise<void>((resolve) => {
        open = resolve;
      });
    registerSlotFill('editor.overlay', {
      id: 'test-overlay',
      Component: () => <span data-testid="overlay-fill" />,
    });
    registerSlotFill('editor.columnFooter', {
      id: 'test-footer',
      Component: () => <span data-testid="footer-fill" />,
    });
    render(screenFor());
    await act(() => Promise.resolve());
    expect(sessions).toHaveLength(1);
    expect(screen.queryByTestId('overlay-fill')).toBeNull();
    expect(sessions[0]?.runtime.footer.querySelector('[data-testid="footer-fill"]')).toBeNull();
    engineMounted = true;
    await act(async () => {
      open();
      await Promise.resolve();
    });
    expect(screen.getByTestId('overlay-fill')).toBeTruthy();
    expect(sessions[0]?.runtime.footer.querySelector('[data-testid="footer-fill"]')).not.toBeNull();
  });

  it('re-renders slot fills on the engine toolSettings topic until unmount (B1b-fix ruling 10)', async () => {
    registerSlotFill('editor.overlay', {
      id: 'test-tools',
      Component: ({ engine }: { engine: Engine }) => (
        <span data-testid="tools-fill">
          {Object.keys(engine.getSnapshot('toolSettings').styles).join(',')}
        </span>
      ),
    });
    const view = render(screenFor());
    await act(() => Promise.resolve());
    expect(screen.getByTestId('tools-fill').textContent).toBe('ballpoint');
    toolStyles = { ballpoint: {}, highlighter: {} };
    act(() => {
      for (const listener of engineListeners.get('toolSettings') ?? []) listener();
    });
    expect(screen.getByTestId('tools-fill').textContent).toBe('ballpoint,highlighter');
    view.unmount();
    expect(engineListeners.get('toolSettings')?.size).toBe(0);
  });
});
