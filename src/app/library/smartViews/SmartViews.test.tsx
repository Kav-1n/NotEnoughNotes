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
import { resetToasts } from '../../status/toasts';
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
});
