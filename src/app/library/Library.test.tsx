import 'fake-indexeddb/auto';
import { useSyncExternalStore, type JSX } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DocsMessage } from '@/storage';
import { createIsolatedIdb, createMemoryBroadcastHub } from '@/test/data';
import { createTestServices, type TestServicesHandle } from '@/test/services';
import { LiveRegion, resetLiveRegion } from '@/ui/a11y';
import { OverlayHost, resetOverlayStack } from '@/ui/overlays';
import { startLayoutObserver } from '../layout';
import { createRouter, type Router } from '../router';
import { ServicesProvider, type AppServices } from '../services';
import { registerSlotFill, resetSlots } from '../slots';
import { getActiveToast, resetToasts } from '../status/toasts';
import { COVERS } from './covers';
import Library, {
  getLibraryActionHandlers,
  registerLibraryImportAction,
  registerNotebookProblemSource,
} from './index';
import { CoverPreview } from './CoverPreview';
import { warmLibrarySheets } from './lazySheets';
import { createNotebook } from './operations';
import { deleteFromTrash } from './trash';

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

// The library warms its sheet chunks at idle; tests start warm like a user who opens a sheet after the first render.
beforeAll(async () => {
  await warmLibrarySheets();
});

afterEach(async () => {
  cleanup();
  resetSlots();
  resetToasts();
  resetOverlayStack();
  resetLiveRegion();
  while (cleanups.length > 0) cleanups.pop()?.();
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

    fireEvent.click(screen.getByRole('button', { name: 'Delete now, Gone' }));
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

// T12b item 4: counts of one read in the singular ("1 notebook", "1 item"), counts of two stay plural.
describe('[LIB-1] [LIB-4] singular counts', () => {
  function folderCardCount(name: string): string | null | undefined {
    const card = screen.getByText(name, { selector: 'strong' }).closest('a');
    return card?.querySelector('small')?.textContent;
  }

  it('a folder card reads "1 notebook" for one notebook and "2 notebooks" for two', async () => {
    const { services, router } = await mount();
    const fall = services.library.accessor.folders.create({ name: 'Fall 2026' }, 'local');
    const spring = services.library.accessor.folders.create({ name: 'Spring 2027' }, 'local');
    await addNotebook(services, 'Seminar Readings', fall.id);
    await addNotebook(services, 'Organic Chemistry', spring.id);
    await addNotebook(services, 'Thermodynamics', spring.id);
    show(services, router);
    await screen.findByText('Fall 2026', { selector: 'strong' });
    expect(folderCardCount('Fall 2026')).toBe('1 notebook');
    expect(folderCardCount('Spring 2027')).toBe('2 notebooks');

    // The count follows the library live, in both directions.
    await act(async () => {
      await addNotebook(services, 'Field Notes', fall.id);
    });
    await waitFor(() => {
      expect(folderCardCount('Fall 2026')).toBe('2 notebooks');
    });
  });

  it('the Empty Trash confirmation reads "1 item" for one item and "2 items" for two', async () => {
    const { services, router } = await mount('#/trash');
    const gone = await addNotebook(services, 'Gone');
    services.library.accessor.trash(gone.id, 'local');
    show(services, router);
    await screen.findByText('Gone');

    fireEvent.click(screen.getByRole('button', { name: 'Empty Trash' }));
    const one = await screen.findByRole('alertdialog');
    expect(one.textContent).toContain(
      "This removes 1 item from this iPad and moves its Google Drive files to Google Drive's trash for 30 more days.",
    );
    fireEvent.click(within(one).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });

    const alsoGone = await addNotebook(services, 'Also gone');
    act(() => {
      services.library.accessor.trash(alsoGone.id, 'local');
    });
    await screen.findByText('Also gone');
    fireEvent.click(screen.getByRole('button', { name: 'Empty Trash' }));
    const two = await screen.findByRole('alertdialog');
    expect(two.textContent).toContain(
      "This removes 2 items from this iPad and moves their Google Drive files to Google Drive's trash for 30 more days.",
    );
    fireEvent.click(within(two).getByRole('button', { name: 'Cancel' }));
    expect(services.library.accessor.listTrash()).toHaveLength(2);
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

  it('D4: a read-only library disables mutations and shows U1 SafetyBanner notice', async () => {
    const { services, router } = await mount();
    vi.spyOn(services.model, 'isReadOnly').mockImplementation((id) => id === 'lib');
    show(services, router);
    const title = await screen.findByText('Update NotEnoughNotes to edit your library');
    const banner = title.closest('[data-safety-banner="notice"]');
    expect(banner?.getAttribute('data-notice-id')).toBe('library.readOnly');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'New' }).disabled).toBe(true);
  });

  it('hosts menus in Popover with grouped More menu, Escape closes and returns focus', async () => {
    const { services, router } = await mount();
    show(services, router);
    const moreBtn = screen.getByRole('button', { name: 'Library options' });
    moreBtn.focus();
    fireEvent.click(moreBtn);
    const dialog = await screen.findByRole('dialog', { name: 'Library options' });
    expect(within(dialog).getByRole('group', { name: 'Sort' })).toBeTruthy();
    expect(within(dialog).getByRole('group', { name: 'View' })).toBeTruthy();
    expect(within(dialog).getByRole('group', { name: 'Actions' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Library options' })).toBeNull();
    });
    expect(document.activeElement).toBe(moreBtn);
  });

  it('folder tree owns only treeitems, supports keyboard navigation, chevron toggle and activation expand', async () => {
    const { services, router } = await mount();
    const a = services.library.accessor.folders.create({ name: 'RootA' }, 'local');
    const b = services.library.accessor.folders.create({ name: 'ChildB', parent: a.id }, 'local');
    services.library.accessor.folders.create({ name: 'LeafC', parent: b.id }, 'local');
    show(services, router);

    const tree = await screen.findByRole('tree', { name: 'Folders' });
    // Every direct child of role="tree" is a role="treeitem" (no sibling buttons).
    expect(Array.from(tree.children).every((el) => el.getAttribute('role') === 'treeitem')).toBe(
      true,
    );
    const items = () => within(tree).getAllByRole('treeitem');
    expect(items()).toHaveLength(3);
    // Single roving tab stop.
    expect(items().filter((el) => el.tabIndex === 0)).toHaveLength(1);

    // Chevron click collapses RootA without navigating.
    const rootItem = first(items());
    const chevron = rootItem.querySelector('[aria-hidden="true"]:not(svg)');
    expect(chevron).not.toBeNull();
    expect(chevron?.getAttribute('tabindex')).toBeNull();
    if (chevron) fireEvent.click(chevron);
    expect(items()).toHaveLength(1);
    expect(router.current()).toEqual({ kind: 'library' });

    // Activating a collapsed folder with children expands it and navigates; activating again never collapses.
    fireEvent.click(first(items()));
    expect(items()).toHaveLength(3);
    expect(router.current()).toEqual({ kind: 'library', folderId: a.id });
    fireEvent.click(first(items()));
    expect(items()).toHaveLength(3);

    // Keyboard: ArrowDown, End, Home, ArrowLeft (collapse / parent), ArrowRight (expand / child).
    const itemAt = (index: number): HTMLElement => {
      const el = items()[index];
      if (!el) throw new Error(`Missing treeitem at ${String(index)}`);
      return el;
    };
    itemAt(0).focus();
    fireEvent.keyDown(itemAt(0), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(itemAt(1));
    fireEvent.keyDown(itemAt(1), { key: 'End' });
    expect(document.activeElement).toBe(itemAt(2));
    fireEvent.keyDown(itemAt(2), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(itemAt(1));
    fireEvent.keyDown(itemAt(1), { key: 'Home' });
    expect(document.activeElement).toBe(itemAt(0));
    fireEvent.keyDown(itemAt(0), { key: 'ArrowLeft' });
    expect(items()).toHaveLength(1);
    fireEvent.keyDown(itemAt(0), { key: 'ArrowRight' });
    expect(items()).toHaveLength(3);
    fireEvent.keyDown(itemAt(0), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(itemAt(1));
  });

  it('Sync issue chip opens quarantine Popover anchored to the chip (Sheet at compact) and retries on click', async () => {
    const { services, router } = await mount();
    const broken = await addNotebook(services, 'Broken');
    const retry = vi.fn(() => Promise.resolve());
    const unregister = registerNotebookProblemSource({
      get: (id) => (id === broken.id ? { quarantined: true } : undefined),
      subscribe: () => () => undefined,
      retry,
    });
    const stopLayout = startLayoutObserver(window);
    try {
      // Medium+ width: non-modal Popover anchored to the chip's rect, no data-sheet-detent.
      Object.defineProperty(window, 'innerWidth', { value: 1180, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 820, configurable: true });
      window.dispatchEvent(new Event('resize'));
      const view = show(services, router);
      const chip = await screen.findByRole('button', { name: /Sync issue/ });
      vi.spyOn(chip, 'getBoundingClientRect').mockReturnValue({
        left: 400,
        top: 200,
        right: 490,
        bottom: 244,
        width: 90,
        height: 44,
        x: 400,
        y: 200,
        toJSON: () => ({}),
      });
      fireEvent.click(chip);
      const pop = await screen.findByRole('dialog', {
        name: /Part of "Broken" couldn't sync cleanly/i,
      });
      expect(pop.getAttribute('aria-modal')).toBe('false');
      expect(pop.getAttribute('data-sheet-detent')).toBeNull();
      expect(pop.style.insetInlineStart).toBe('170px');
      expect(pop.style.insetBlockStart).toBe('252px');
      expect(within(pop).getByText(/Nothing on this iPad was lost/)).toBeTruthy();
      fireEvent.click(within(pop).getByRole('button', { name: 'Retry now' }));
      await waitFor(() => {
        expect(retry).toHaveBeenCalledWith(broken.id);
      });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });

      // Compact width: renders as a medium-detent Sheet.
      Object.defineProperty(window, 'innerWidth', { value: 375, configurable: true });
      window.dispatchEvent(new Event('resize'));
      fireEvent.click(screen.getByRole('button', { name: /Sync issue/ }));
      const compactSheet = await screen.findByRole('dialog', {
        name: /Part of "Broken" couldn't sync cleanly/i,
      });
      expect(compactSheet.getAttribute('data-sheet-detent')).toBe('medium');
      view.unmount();
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: 1180, configurable: true });
      window.dispatchEvent(new Event('resize'));
      stopLayout();
      unregister();
    }
  });

  it('library.sync renders chipFull when collapsed at >=744, icon below 744, and null fill leaves no wrapper', async () => {
    const { services, router } = await mount();
    await services.device.set('library.sidebarCollapsed', true);
    const stopLayout = startLayoutObserver(window);
    try {
      const seen: string[] = [];
      registerSlotFill('library.sync', {
        id: 'sync-test',
        Component: ({ presentation }) => {
          seen.push(presentation);
          return <span data-testid="sync-header">{presentation}</span>;
        },
      });

      Object.defineProperty(window, 'innerWidth', { value: 1180, configurable: true });
      window.dispatchEvent(new Event('resize'));
      const view1 = show(services, router);
      expect((await screen.findByTestId('sync-header')).textContent).toBe('chipFull');
      view1.unmount();

      Object.defineProperty(window, 'innerWidth', { value: 600, configurable: true });
      window.dispatchEvent(new Event('resize'));
      const view2 = show(services, router);
      expect((await screen.findByTestId('sync-header')).textContent).toBe('icon');
      view2.unmount();

      // Null fill leaves no extra wrapper or gap in header actions / lockup.
      resetSlots();
      registerSlotFill('library.sync', {
        id: 'null-fill',
        Component: () => null,
      });
      Object.defineProperty(window, 'innerWidth', { value: 1180, configurable: true });
      window.dispatchEvent(new Event('resize'));
      const view3 = show(services, router);
      const moreBtn = await screen.findByRole('button', { name: 'Library options' });
      expect(moreBtn.parentElement?.children).toHaveLength(2);
      view3.unmount();
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: 1180, configurable: true });
      window.dispatchEvent(new Event('resize'));
      stopLayout();
    }
  });

  it('sibling-tab purge over shared IDB and broadcast drops the card live', async () => {
    const idb = createIsolatedIdb().indexedDB;
    const hub = createMemoryBroadcastHub<DocsMessage>();
    const dbName = 'nen-sibling-purge-test';
    const h1 = await createTestServices({ dbName, indexedDB: idb, docBroadcastHub: hub });
    const h2 = await createTestServices({ dbName, indexedDB: idb, docBroadcastHub: hub });
    handles.push(h1, h2);

    const entry = await addNotebook(h1.services, 'SharedNote');
    await h1.services.docStore.flush();

    window.history.replaceState(null, '', '/#/');
    const router = createRouter(window);
    router.start();
    routers.push(router);
    show(h1.services, router);
    await screen.findByRole('link', { name: /^SharedNote/ });

    // Tab 2 trashes and purges the notebook.
    await waitFor(() => {
      expect(h2.services.library.accessor.notebooks.get(entry.id)).not.toBeNull();
    });
    h2.services.library.accessor.trash(entry.id, 'local');
    const trashed = h2.services.library.accessor.listTrash()[0];
    expect(trashed).toBeDefined();
    if (trashed) await deleteFromTrash(h2.services, trashed);

    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /^SharedNote/ })).toBeNull();
    });
  });

  it('NewNotebookSheet names radiogroups via aria-labelledby, COVERS.ivory carries paper, and list view shows folder pill', async () => {
    expect(COVERS.ivory.paper).toBe('ivory');
    const { container: coverContainer } = render(
      <CoverPreview cover={{ kind: 'palette', id: 'ivory' }} />,
    );
    expect(coverContainer.firstElementChild?.getAttribute('data-paper')).toBe('ivory');
    cleanup();

    const { services, router } = await mount();
    const folder = services.library.accessor.folders.create({ name: 'Biology' }, 'local');
    await addNotebook(services, 'Cells', folder.id);
    await services.device.set('library.view', 'list');
    show(services, router);

    // Cross-folder All notebooks list view shows the folder pill.
    const article = (await screen.findByRole('link', { name: /^Cells/ })).closest('article');
    expect(article).not.toBeNull();
    if (article) expect(within(article).getByText('Biology')).toBeTruthy();

    // Open New Notebook sheet and check named radiogroups.
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New notebook' }));
    const groups = await screen.findAllByRole('radiogroup');
    expect(groups).toHaveLength(2);
    for (const group of groups) {
      const labelledBy = group.getAttribute('aria-labelledby');
      expect(labelledBy).toBeTruthy();
      expect(document.getElementById(labelledBy ?? '')?.tagName).toBe('LEGEND');
    }
  });

  it('shows separately registered pdf and images import actions in the New menu and drops one on unsubscribe', async () => {
    const { services, router } = await mount();
    const unsubPdf = registerLibraryImportAction('pdf', vi.fn());
    const unsubImages = registerLibraryImportAction('images', vi.fn());
    cleanups.push(unsubPdf, unsubImages);

    show(services, router);
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    expect(await screen.findByRole('menuitem', { name: 'Import PDF' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Import images' })).toBeTruthy();

    act(() => {
      unsubPdf();
    });
    await waitFor(() => {
      expect(screen.queryByRole('menuitem', { name: 'Import PDF' })).toBeNull();
    });
    expect(screen.getByRole('menuitem', { name: 'Import images' })).toBeTruthy();
  });
});

describe('[P1-B] lazy sheets, warm open', () => {
  it('opens the New notebook sheet in the same render with focus inside, closes on Escape and returns focus to the opener', async () => {
    const { services, router } = await mount();
    show(services, router);
    const opener = screen.getByRole('button', { name: 'New' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'New notebook' }));

    // No await between the click and these queries: a warm sheet is on screen in the same render, with no fallback.
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('textbox', { name: /title/i })).toBeTruthy();
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'New' }));
    });
  });
});
