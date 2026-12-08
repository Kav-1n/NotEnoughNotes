import 'fake-indexeddb/auto';
import { useSyncExternalStore, type JSX } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { orderBetween, type CreateNotebookHistoryOptions, type NotebookHistory } from '@/model';

const capturedHistory = vi.hoisted(() => ({ current: null as NotebookHistory | null }));
function getCapturedHistory(): NotebookHistory | null {
  return capturedHistory.current;
}
vi.mock('@/model', async (importOriginal) => {
  const actual = await importOriginal<{
    createNotebookHistory: (opts: CreateNotebookHistoryOptions) => NotebookHistory;
  }>();
  return {
    ...actual,
    createNotebookHistory: (opts: CreateNotebookHistoryOptions) => {
      const h = actual.createNotebookHistory(opts);
      capturedHistory.current = h;
      return h;
    },
  };
});
import { createIsolatedIdb } from '@/test/data';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { LiveRegion, resetLiveRegion } from '@/ui/a11y';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { t } from '@/ui/strings';
import { startLayoutObserver } from '../../layout';
import { createRouter, type Router } from '../../router';
import { ServicesProvider, type AppServices } from '../../services';
import { resetSlots } from '../../slots';
import { resetToasts } from '../../status/toasts';
import type * as LazySheetsModule from '../lazySheets';
import { warmLibrarySheets } from '../lazySheets';
import Library from '../index';

// The idle warm-up timer would count in the "exactly one timer" assertions below; sheets are warmed explicitly instead.
vi.mock('../lazySheets', async (importOriginal) => ({
  ...(await importOriginal<typeof LazySheetsModule>()),
  warmLibrarySheetsWhenIdle: () => () => undefined,
}));

beforeAll(async () => {
  await warmLibrarySheets();
});

const handles: TestServicesHandle[] = [];
let routers: Router[] = [];
const cleanups: (() => void)[] = [];

function Harness({ services, router }: { services: AppServices; router: Router }): JSX.Element {
  const route = useSyncExternalStore(
    (listener) => router.subscribe(listener),
    () => router.current(),
  );
  return (
    <ServicesProvider services={services}>
      <Library route={route} router={router} />
      <OverlayHost />
      <LiveRegion />
    </ServicesProvider>
  );
}

async function mount(hash = '#/') {
  const handle = await createTestServices({ indexedDB: createIsolatedIdb().indexedDB });
  handles.push(handle);
  const services = handle.services;
  window.history.replaceState(null, '', '/' + hash);
  const router = createRouter(window);
  router.start();
  routers.push(router);
  return { handle, services, router };
}

afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  while (cleanups.length > 0) cleanups.pop()?.();
  for (const r of routers) r.dispose();
  routers = [];
  for (const h of handles) await h.dispose();
  handles.length = 0;
  resetSlots();
  resetToasts();
  resetLiveRegion();
  resetOverlayStack();
  vi.restoreAllMocks();
});

describe('src/app/library/smartViews — R6 undo/redo & R5 date timers (B9b-fix R3)', () => {
  it('supports one-step undo and redo for create, edit, move, and delete with en.ts labels (R6)', async () => {
    cleanups.push(startLayoutObserver());
    const { services, router } = await mount('#/');
    const lib = services.library.accessor;

    capturedHistory.current = null;
    render(<Harness services={services} router={router} />);
    await screen.findByRole('button', { name: 'New smart view' });

    // 1. Create via UI
    fireEvent.click(screen.getByRole('button', { name: 'New smart view' }));
    const createDialog = await screen.findByRole('dialog', { name: 'New smart view' });
    fireEvent.change(within(createDialog).getByLabelText('Name'), {
      target: { value: 'Alpha View' },
    });
    fireEvent.click(within(createDialog).getByRole('radio', { name: 'Starred only' }));
    fireEvent.click(within(createDialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(lib.smartViews.list().map((v) => v.name)).toEqual(['Alpha View']);
    });
    const firstView = lib.smartViews.list()[0];
    if (!firstView) throw new Error('Expected created view');
    const svId = firstView.id;
    const history = getCapturedHistory();
    if (!history) throw new Error('Expected captured history');
    expect(history.top?.label).toBe(t('library.undoCreateSmartView'));

    act(() => {
      history.undo();
    });
    expect(lib.smartViews.list()).toHaveLength(0);

    act(() => {
      history.redo();
    });
    expect(lib.smartViews.list().map((v) => v.name)).toEqual(['Alpha View']);

    // 2. Edit via UI
    const editBtn = screen.getAllByRole('button', { name: 'Edit filter' })[0];
    if (!editBtn) throw new Error('Expected Edit filter button');
    fireEvent.click(editBtn);
    const editDialog = await screen.findByRole('dialog', { name: 'Edit filter' });
    fireEvent.change(within(editDialog).getByLabelText('Name'), {
      target: { value: 'Beta View' },
    });
    const editForm = editDialog.querySelector('form');
    if (!editForm) throw new Error('Expected edit form');
    fireEvent.submit(editForm);

    await waitFor(() => {
      expect(lib.smartViews.get(svId)?.name).toBe('Beta View');
    });
    expect(history.top?.label).toBe(t('library.undoUpdateSmartView'));

    act(() => {
      history.undo();
    });
    expect(lib.smartViews.get(svId)?.name).toBe('Alpha View');

    act(() => {
      history.redo();
    });
    expect(lib.smartViews.get(svId)?.name).toBe('Beta View');

    // 3. Move (reorder) through library history
    const second = lib.smartViews.create({ id: 'sv-second', name: 'Second', starred: true });
    const firstOrder = lib.smartViews.get(svId)?.order;
    if (!firstOrder) throw new Error('Expected order');
    const beforeFirst = orderBetween(null, firstOrder);
    history.run('Move smart view', undefined, () => {
      services.library.doc.transact(() => {
        lib.smartViews.move(second.id, beforeFirst);
      }, 'local');
    });
    expect(lib.smartViews.list().map((v) => v.id)).toEqual(['sv-second', svId]);
    act(() => {
      history.undo();
    });
    expect(lib.smartViews.list().map((v) => v.id)).toEqual([svId, 'sv-second']);
    act(() => {
      history.redo();
    });
    expect(lib.smartViews.list().map((v) => v.id)).toEqual(['sv-second', svId]);

    // 4. Delete via UI
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const delDialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(delDialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(lib.smartViews.get(svId)).toBeNull();
    });
    expect(history.top?.label).toBe(t('library.undoDeleteSmartView'));

    act(() => {
      history.undo();
    });
    expect(lib.smartViews.get(svId)?.name).toBe('Beta View');

    act(() => {
      history.redo();
    });
    expect(lib.smartViews.get(svId)).toBeNull();
  });

  it('schedules a single midnight timer, re-evaluates today view at midnight and visibilitychange, and clears on unmount (R5)', async () => {
    const startMs = new Date(2026, 2, 8, 23, 59, 50, 0).getTime();

    cleanups.push(startLayoutObserver());
    const { services, router } = await mount('#/');
    vi.useFakeTimers();
    vi.setSystemTime(startMs);
    let fakeNow = startMs;
    vi.spyOn(services.clock, 'now').mockImplementation(() => fakeNow);

    services.library.doc.transact(() => {
      services.library.accessor.notebooks.create({ title: 'Today Note' }, 'local');
      services.library.accessor.smartViews.create({
        id: 'sv-today',
        name: 'Today View',
        dateField: 'created',
        datePreset: 'today',
      });
    }, 'local');

    const view = render(<Harness services={services} router={router} />);
    const row = screen.getByRole('link', { name: /Today View/i });
    expect(row.textContent).toContain('1');

    // Exactly one pending timer for next local midnight
    expect(vi.getTimerCount()).toBe(1);

    // Advance to just after local midnight (2026-03-09 00:00:01)
    fakeNow = new Date(2026, 2, 9, 0, 0, 1, 0).getTime();
    act(() => {
      vi.advanceTimersByTime(11_000);
    });
    expect(row.textContent).toContain('0');
    expect(vi.getTimerCount()).toBe(1);

    // Simulate date advancing while hidden, then visibilitychange to visible
    fakeNow = new Date(2026, 2, 10, 10, 0, 0, 0).getTime();
    act(() => {
      services.library.doc.transact(() => {
        services.library.accessor.notebooks.create({ title: 'Mar 10 Note' }, 'local');
      }, 'local');
    });
    expect(row.textContent).toContain('1');

    fakeNow = new Date(2026, 2, 11, 9, 0, 0, 0).getTime();
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'visible',
    });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(row.textContent).toContain('0');

    // Unmount leaves no pending timer
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
