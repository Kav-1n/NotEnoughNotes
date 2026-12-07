import 'fake-indexeddb/auto';
import { useSyncExternalStore, type JSX } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createIsolatedIdb } from '@/test/data';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { LiveRegion, resetLiveRegion } from '@/ui/a11y';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { createRouter, type Router } from '../router';
import { ServicesProvider, type AppServices } from '../services';
import { registerSlotFill, resetSlots } from '../slots';
import { getActiveToast, resetToasts } from '../status/toasts';
import Library, { getLibraryActionHandlers, registerNotebookProblemSource } from './index';
import { createNotebook } from './operations';

const handles: TestServicesHandle[] = [];
let routers: Router[] = [];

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

function show(services: AppServices, router: Router) {
  return render(<Harness services={services} router={router} />);
}

async function addNotebook(services: AppServices, title: string, folder: string | null = null) {
  return createNotebook(
    services,
    {
      title,
      folder,
      cover: { kind: 'page1' },
      defaults: { size: { w: 595, h: 842 }, template: { kind: 'lined' }, paper: 'white' },
    },
    (write) => services.library.doc.transact(write, 'local'),
  );
}

function first<T>(items: readonly T[]): T {
  const [item] = items;
  if (item === undefined) throw new Error('Expected at least one match');
  return item;
}

async function chooseMenu(user: string, item: string) {
  fireEvent.click(screen.getByRole('button', { name: user }));
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
}

afterEach(async () => {
  cleanup();
  resetSlots();
  resetToasts();
  resetOverlayStack();
  resetLiveRegion();
  for (const router of routers) router.dispose();
  routers = [];
  while (handles.length > 0) await handles.pop()?.dispose();
  vi.restoreAllMocks();
});

describe('[LIB-5] Quick note', () => {
  it('creates a dated default notebook with no modal, records Recent and navigates to the editor route', async () => {
    const { services, router } = await mount();
    show(services, router);
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Quick note' }));
    await waitFor(() => {
      expect(router.current().kind).toBe('editor');
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    const [entry] = services.library.accessor.notebooks.list();
    expect(entry?.title).toMatch(/^Quick note – /);
    expect(entry?.pageCount).toBe(1);
    expect(services.device.get('library.recents')[0]?.notebookId).toBe(entry?.id);
  });
});

describe('[LIB-1] [LIB-2] [LIB-3] notebooks and folders', () => {
  it('New notebook sheet creates a notebook with the chosen title and opens it', async () => {
    const { services, router } = await mount();
    show(services, router);
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New notebook' }));
    const title = await screen.findByRole('textbox', { name: /title/i });
    fireEvent.change(title, { target: { value: 'Physics' } });
    fireEvent.click(screen.getByRole('button', { name: /^create/i }));
    await waitFor(() => {
      expect(router.current().kind).toBe('editor');
    });
    expect(services.library.accessor.notebooks.list().map((entry) => entry.title)).toEqual([
      'Physics',
    ]);
  });

  it('star, rename, tag, filter by tag and trash from the options menu', async () => {
    const { services, router } = await mount();
    const entry = await addNotebook(services, 'Chem');
    show(services, router);
    await screen.findByRole('link', { name: /^Chem/ });

    await chooseMenu('Options for Chem', 'Star');
    await waitFor(() => {
      expect(services.library.accessor.notebooks.get(entry.id)?.starred).toBe(true);
    });

    await chooseMenu('Options for Chem', 'Rename');
    const field = await screen.findByRole('textbox');
    fireEvent.change(field, { target: { value: 'Chemistry' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('link', { name: /^Chemistry/ });

    await chooseMenu('Options for Chemistry', 'Edit tags');
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'exam' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(
        services.library.accessor.tags.list().map((tag) => tag.name.replace(/^#/, '')),
      ).toEqual(['exam']);
    });
    const tag = services.library.accessor.tags.list()[0];
    expect(services.library.accessor.notebooks.get(entry.id)?.tags).toEqual([tag?.id]);

    act(() => {
      router.navigate({ kind: 'tag', tagId: tag?.id ?? '' });
    });
    await screen.findByRole('link', { name: /^Chemistry/ });

    await chooseMenu('Options for Chemistry', 'Move to Trash');
    await waitFor(() => {
      expect(services.library.accessor.listTrash()).toHaveLength(1);
    });
  });

  it('shows a Starred view that updates live', async () => {
    const { services, router } = await mount('#/starred');
    const entry = await addNotebook(services, 'Fav');
    show(services, router);
    expect(await screen.findByText('No starred notebooks')).toBeTruthy();
    act(() => {
      services.library.doc.transact(
        () => services.library.accessor.notebooks.update(entry.id, { starred: true }),
        'local',
      );
    });
    await screen.findByRole('link', { name: /^Fav/ });
  });

  it('rejects a circular folder move inline without mutating lib', async () => {
    const { services, router } = await mount();
    const a = services.library.accessor.folders.create({ name: 'Alpha' }, 'local');
    const b = services.library.accessor.folders.create({ name: 'Beta', parent: a.id }, 'local');
    show(services, router);
    await screen.findAllByText('Alpha');
    fireEvent.click(first(screen.getAllByRole('button', { name: 'Options for Alpha' })));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Move to folder…' }));
    const picker = await screen.findByRole('combobox');
    fireEvent.change(picker, { target: { value: b.id } });
    fireEvent.click(screen.getByRole('button', { name: 'Move' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(services.library.accessor.folders.get(a.id)?.parent).toBeNull();
  });

  it('breadcrumbs show the folder trail at regular widths and filter the folder contents', async () => {
    const { services, router } = await mount();
    const a = services.library.accessor.folders.create({ name: 'Alpha' }, 'local');
    const b = services.library.accessor.folders.create({ name: 'Beta', parent: a.id }, 'local');
    await addNotebook(services, 'Deep', b.id);
    await addNotebook(services, 'Elsewhere');
    act(() => {
      router.navigate({ kind: 'library', folderId: b.id });
    });
    show(services, router);
    const trail = await screen.findByRole('navigation', { name: 'Folder path' });
    expect(within(trail).getByText('Alpha')).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Deep/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Elsewhere/ })).toBeNull();
  });

  it('search filters titles and #tags and keeps ?q in the route', async () => {
    const { services, router } = await mount();
    await addNotebook(services, 'Algebra');
    await addNotebook(services, 'History');
    show(services, router);
    await screen.findByRole('link', { name: /^Algebra/ });
    const search = first(screen.getAllByRole('searchbox'));
    fireEvent.change(search, { target: { value: 'alg' } });
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /^History/ })).toBeNull();
    });
    expect(window.location.hash).toContain('q=alg');
    fireEvent.change(search, { target: { value: '' } });
    await screen.findByRole('link', { name: /^History/ });
  });

  it('duplicates a notebook with new ids and a copy title', async () => {
    const { services, router } = await mount();
    const original = await addNotebook(services, 'Orig');
    show(services, router);
    await chooseMenu('Options for Orig', 'Duplicate');
    await waitFor(() => {
      expect(services.library.accessor.notebooks.list()).toHaveLength(2);
    });
    const copy = services.library.accessor.notebooks
      .list()
      .find((entry) => entry.id !== original.id);
    expect(copy?.title).toBe('Orig copy');
  });

  it('multi-select disables batch actions until a notebook is selected', async () => {
    const { services, router } = await mount();
    await addNotebook(services, 'One');
    show(services, router);
    await screen.findByRole('link', { name: /^One/ });
    fireEvent.click(screen.getByRole('button', { name: 'Select' }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Move to Trash' }).disabled).toBe(
      true,
    );
    fireEvent.click(await screen.findByRole('button', { name: /^One/ }));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Move to Trash' }).disabled).toBe(
      false,
    );
  });
});

describe('[LIB-4] Trash view', () => {
  it('shows a 30-day countdown, restores in one tap and confirms Delete now with Cancel focused', async () => {
    const { services, router } = await mount('#/trash');
    const entry = await addNotebook(services, 'Gone');
    services.library.accessor.trash(entry.id, 'local');
    show(services, router);
    await screen.findByText('Gone');
    expect(screen.getByText(/30 days left/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Gone now' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(services.library.accessor.listTrash()).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Restore Gone' }));
    await waitFor(() => {
      expect(services.library.accessor.listTrash()).toHaveLength(0);
    });
    await waitFor(() => {
      expect(getActiveToast()).not.toBeNull();
    });
  });
});

describe('[SYNC-3] badges, Recovered and seams', () => {
  it('renders the three per-notebook problem badges from the NotebookProblemSource seam', async () => {
    const { services, router } = await mount();
    const a = await addNotebook(services, 'Newer');
    const b = await addNotebook(services, 'Format');
    const c = await addNotebook(services, 'Broken');
    const states = new Map([
      [a.id, { readOnly: true }],
      [b.id, { syncUpdate: true }],
      [c.id, { quarantined: true }],
    ]);
    const unregister = registerNotebookProblemSource({
      get: (id) => states.get(id),
      subscribe: () => () => undefined,
    });
    show(services, router);
    await screen.findByText('Update to edit');
    expect(screen.getByText('Update to sync')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Sync issue/ })).toBeTruthy();
    unregister();
  });

  it('shows Recovered and dismisses it with Keep (device-only)', async () => {
    const { services, router } = await mount();
    const entry = await addNotebook(services, 'Saved');
    services.library.doc.transact(
      () => services.library.accessor.notebooks.update(entry.id, { recoveredFrom: 'old' }),
      'local',
    );
    show(services, router);
    await screen.findByText('Recovered');
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    await waitFor(() => {
      expect(screen.queryByText('Recovered')).toBeNull();
    });
    expect(services.device.get('library.recoveredDismissed')).toEqual([entry.id]);
  });

  it('opens a notebook through one stretched link whose name starts with the title (m4)', async () => {
    const { services, router } = await mount();
    const entry = await addNotebook(services, 'Open me');
    show(services, router);
    const link = await screen.findByRole('link', { name: /^Open me/ });
    fireEvent.click(link);
    expect(router.current()).toMatchObject({ kind: 'editor', notebookId: entry.id });
    await waitFor(() => {
      expect(services.device.get('library.recents').map((item) => item.notebookId)).toEqual([
        entry.id,
      ]);
    });
  });

  it('exposes action handlers only while mounted and fills library.sync in the sidebar footer', async () => {
    const { services, router } = await mount();
    const seen: string[] = [];
    registerSlotFill('library.sync', {
      id: 'test',
      Component: ({ presentation }) => {
        seen.push(presentation);
        return <span data-testid="sync-fill">{presentation}</span>;
      },
    });
    expect(getLibraryActionHandlers()).toBeNull();
    const view = show(services, router);
    await screen.findByTestId('sync-fill');
    expect(seen).toContain('sidebarRow');
    expect(getLibraryActionHandlers()).not.toBeNull();
    view.unmount();
    expect(getLibraryActionHandlers()).toBeNull();
  });

  it('D4: a read-only library disables mutations and shows the update banner', async () => {
    const { services, router } = await mount();
    vi.spyOn(services.model, 'isReadOnly').mockImplementation((id) => id === 'lib');
    show(services, router);
    await screen.findByText('Update NotEnoughNotes to edit your library');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'New' }).disabled).toBe(true);
  });
});
