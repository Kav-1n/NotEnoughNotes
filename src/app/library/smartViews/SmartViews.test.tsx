import 'fake-indexeddb/auto';
import { useSyncExternalStore, type JSX } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createIsolatedIdb } from '@/test/data';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { LiveRegion, resetLiveRegion } from '@/ui/a11y';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { startLayoutObserver } from '../../layout';
import { createRouter, type Router } from '../../router';
import { ServicesProvider, type AppServices } from '../../services';
import { resetSlots } from '../../slots';
import { getActiveToast, resetToasts } from '../../status/toasts';
import Library from '../index';
import { createNotebook } from '../operations';
import { SmartViewSheet } from './SmartViewSheet';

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

async function mount(hash = '#/', readOnly = false) {
  const handle = await createTestServices({ indexedDB: createIsolatedIdb().indexedDB });
  handles.push(handle);
  const services = handle.services;
  if (readOnly) {
    vi.spyOn(services.model, 'isReadOnly').mockImplementation((id) => id === 'lib');
  }
  window.history.replaceState(null, '', '/' + hash);
  const router = createRouter(window);
  router.start();
  routers.push(router);
  return { handle, services, router };
}

function show(services: AppServices, router: Router) {
  return render(<Harness services={services} router={router} />);
}

async function addNotebook(services: AppServices, title: string, starred = false) {
  const entry = await createNotebook(
    services,
    {
      title,
      folder: null,
      cover: { kind: 'page1' },
      defaults: { size: { w: 595, h: 842 }, template: { kind: 'lined' }, paper: 'white' },
    },
    (write) => services.library.doc.transact(write, 'local'),
  );
  if (starred) {
    services.library.doc.transact(() => {
      services.library.accessor.notebooks.update(entry.id, { starred: true });
    }, 'local');
  }
  return entry;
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

describe('src/app/library/smartViews — [LIB-5]', () => {
  it('updates sidebar counts and active view live without opening nb: docs', async () => {
    cleanups.push(startLayoutObserver());
    const { services, router } = await mount('#/');
    const openSpy = vi.spyOn(services.docStore, 'open');

    const lib = services.library.accessor;
    let calcTagId = '';
    let svId = '';
    services.library.doc.transact(() => {
      calcTagId = lib.tags.create({ name: 'calculus' }).id;
      svId = lib.smartViews.create({
        name: 'Starred Calc',
        tags: [calcTagId],
        starred: true,
      }).id;
    }, 'local');

    const nb1 = await addNotebook(services, 'Calc 101', true);
    const nb2 = await addNotebook(services, 'Calc 102', true);
    services.library.doc.transact(() => {
      lib.notebooks.addTag(nb1.id, calcTagId);
    }, 'local');

    openSpy.mockClear();
    show(services, router);

    // Sidebar row shows live count 1
    const row = await screen.findByRole('link', { name: /Starred Calc/i });
    expect(row.textContent).toContain('1');

    // Navigate to Smart View
    fireEvent.click(row);
    expect(router.current()).toEqual({ kind: 'view', viewId: svId });
    expect(row.getAttribute('aria-current')).toBe('page');
    expect(await screen.findByText('Calc 101')).toBeTruthy();

    // Tagging the second matching notebook updates both list and badge live
    act(() => {
      services.library.doc.transact(() => {
        lib.notebooks.addTag(nb2.id, calcTagId);
      }, 'local');
    });

    await waitFor(() => {
      expect(screen.getByText('Calc 102')).toBeTruthy();
      expect(row.textContent).toContain('2');
    });

    // Zero nb: or pg: documents were opened by Smart View evaluation
    const nbCalls = openSpy.mock.calls.filter(
      ([id]) => typeof id === 'string' && (id.startsWith('nb:') || id.startsWith('pg:')),
    );
    expect(nbCalls).toHaveLength(0);
  });

  it('renders R2 missing-view EmptyState, updates live if view arrives, and navigates to #/ on delete', async () => {
    cleanups.push(startLayoutObserver());
    const { services, router } = await mount('#/view/sv-remote');
    show(services, router);

    expect(
      await screen.findByText('This smart view may have been deleted on another device.'),
    ).toBeTruthy();

    // Arrives via sync
    act(() => {
      services.library.doc.transact(() => {
        services.library.accessor.smartViews.create({
          id: 'sv-remote',
          name: 'Synced View',
          starred: true,
        });
      }, 'remote');
    });

    expect(await screen.findByRole('heading', { name: 'Synced View' })).toBeTruthy();

    // Delete from header
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(router.current()).toEqual({ kind: 'library' });
      expect(services.library.accessor.smartViews.get('sv-remote')).toBeNull();
    });
  });

  it('disables create, edit, rename, and delete controls when lib is read-only (D4)', async () => {
    cleanups.push(startLayoutObserver());
    const { services, router } = await mount('#/view/sv-ro', false);
    services.library.doc.transact(() => {
      services.library.accessor.smartViews.create({
        id: 'sv-ro',
        name: 'ReadOnly View',
        starred: true,
      });
    }, 'local');
    vi.spyOn(services.model, 'isReadOnly').mockImplementation((id) => id === 'lib');

    show(services, router);
    expect(
      (await screen.findByRole<HTMLButtonElement>('button', { name: 'New smart view' })).disabled,
    ).toBe(true);
    for (const btn of screen.getAllByRole<HTMLButtonElement>('button', { name: 'Edit filter' })) {
      expect(btn.disabled).toBe(true);
    }
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Rename' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Delete' }).disabled).toBe(true);
  });

  it('validates SmartViewSheet inputs, custom date range, and renders removable deleted-tag chip', () => {
    const onSave = vi.fn();
    const onClose = vi.fn();
    render(
      <>
        <SmartViewSheet
          initial={{
            id: 'sv-1',
            name: 'Old View',
            order: 'a0',
            createdAt: { ms: 1000, counter: 0 },
            tags: ['deleted-tag-id'],
            tagMode: 'any',
            starred: null,
            dateField: 'edited',
            datePreset: 'custom',
            dateFrom: '2026-03-10',
            dateTo: '2026-03-05',
          }}
          tags={[]}
          activeNotebooks={[]}
          nowMs={Date.parse('2026-03-08T12:00:00Z')}
          onClose={onClose}
          onSave={onSave}
        />
        <OverlayHost />
      </>,
    );

    // Deleted tag chip is shown and removable
    expect(screen.getByText('Deleted tag')).toBeTruthy();
    // Inverted date range shows alert and disables Save
    expect(screen.getByRole('alert').textContent).toContain(
      'Start date must be on or before end date.',
    );
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);

    // Fix dateTo
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-03-15' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({
      name: 'Old View',
      tags: ['deleted-tag-id'],
      dateFrom: '2026-03-10',
      dateTo: '2026-03-15',
    });
  });

  it('preserves concurrent rename and tag addition when Edit sheet saves a single-field change, and skips empty patch (B9b-fix R1)', async () => {
    cleanups.push(startLayoutObserver());
    const { services, router } = await mount('#/view/sv-edit');
    const lib = services.library.accessor;
    let t1 = '';
    let t9 = '';
    services.library.doc.transact(() => {
      t1 = lib.tags.create({ name: 't1' }).id;
      t9 = lib.tags.create({ name: 't9' }).id;
      lib.smartViews.create({
        id: 'sv-edit',
        name: 'Initial',
        tags: [t1],
        starred: null,
      });
    }, 'local');

    show(services, router);
    await screen.findByRole('heading', { name: 'Initial' });

    // Open Edit sheet
    const editBtn1 = screen.getAllByRole('button', { name: 'Edit filter' })[0];
    if (!editBtn1) throw new Error('Expected Edit filter button');
    fireEvent.click(editBtn1);
    const dialog = await screen.findByRole('dialog', { name: 'Edit filter' });

    // Saving without changes writes nothing and adds no undo step
    const updateSpy = vi.spyOn(lib.smartViews, 'update');
    const docUpdates: Uint8Array[] = [];
    const onDocUpdate = (u: Uint8Array) => docUpdates.push(u);
    services.library.doc.on('updateV2', onDocUpdate);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(updateSpy).not.toHaveBeenCalled();
    expect(docUpdates).toHaveLength(0);
    services.library.doc.off('updateV2', onDocUpdate);
    updateSpy.mockRestore();

    // Re-open Edit sheet
    const editBtn2 = screen.getAllByRole('button', { name: 'Edit filter' })[0];
    if (!editBtn2) throw new Error('Expected Edit filter button');
    fireEvent.click(editBtn2);
    const dialog2 = await screen.findByRole('dialog', { name: 'Edit filter' });

    // Concurrent sync updates rename + add t9 while sheet is open
    act(() => {
      services.library.doc.transact(() => {
        lib.smartViews.update('sv-edit', { name: 'Renamed', tagsAdded: [t9] });
      }, 'remote');
    });

    // User changes only Starred in the sheet and saves
    fireEvent.click(within(dialog2).getByRole('radio', { name: 'Starred only' }));
    fireEvent.click(within(dialog2).getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      const updated = lib.smartViews.get('sv-edit');
      expect(updated?.name).toBe('Renamed');
      expect(updated?.starred).toBe(true);
      expect(updated?.tags).toEqual([t1, t9].sort());
    });
  });

  it('keeps the view route and shows an error toast if delete throws (B9b-fix R4)', async () => {
    cleanups.push(startLayoutObserver());
    const { services, router } = await mount('#/view/sv-fail');
    services.library.doc.transact(() => {
      services.library.accessor.smartViews.create({
        id: 'sv-fail',
        name: 'Protected View',
        starred: true,
      });
    }, 'local');

    show(services, router);
    await screen.findByRole('heading', { name: 'Protected View' });

    vi.spyOn(services.library.accessor.smartViews, 'delete').mockImplementation(() => {
      throw new Error('disk full');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(router.current()).toEqual({ kind: 'view', viewId: 'sv-fail' });
      expect(getActiveToast()?.message).toBeTruthy();
    });
  });

  it('opens the row menu once on 450 ms touch long press on a SmartViewsSidebarSection row without navigating (Nit 3)', async () => {
    cleanups.push(startLayoutObserver());
    const { services, router } = await mount('#/');
    services.library.doc.transact(() => {
      services.library.accessor.smartViews.create({
        id: 'sv-lp',
        name: 'Long Press View',
        starred: true,
      });
    }, 'local');

    vi.useFakeTimers();
    show(services, router);

    const row = screen.getByRole('link', { name: /Long Press View/i });
    fireEvent.pointerDown(row, { pointerId: 1, pointerType: 'touch', clientX: 40, clientY: 90 });
    act(() => {
      vi.advanceTimersByTime(450);
    });

    expect(screen.getAllByRole('menu')).toHaveLength(1);
    expect(screen.getByRole('menuitem', { name: 'Edit filter…' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Rename…' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Delete…' })).toBeTruthy();

    fireEvent.pointerUp(row, { pointerId: 1, pointerType: 'touch' });
    fireEvent.click(row);
    expect(router.current()).toEqual({ kind: 'library' });
  });
});
