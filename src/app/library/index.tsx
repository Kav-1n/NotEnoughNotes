import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type MouseEvent,
} from 'react';
import {
  canMoveFolder,
  createNotebookHistory,
  isTrashed,
  notebookDocId,
  type FolderRecord,
  // region B9b
  type SmartViewRecord,
  // endregion B9b
  type TrashItem,
} from '@/model';
import { useAnnounce } from '@/ui/a11y';
import { Icon } from '@/ui/icons';
import {
  ContextMenu,
  Dialog,
  EmptyState,
  Popover,
  type AnchorRect,
  type ContextMenuGroup,
  type ContextMenuItem,
} from '@/ui/overlays';
import { Button, IconButton, SearchField, TagChip } from '@/ui/primitives';
import { SafetyBanner } from '@/ui/status/SafetyBanner';
import { t, tPlural } from '@/ui/strings';
import { formatNumber } from '@/ui/strings/format';
import { sidebarModeFor, useLargeText, useWidthClass } from '../layout';
import { formatRoute, type Route, type ScreenComponentProps } from '../router';
import { useServices } from '../services';
import type { DeviceSettingKey } from '../services/device/keys';
import { Slot } from '../slots';
import { showToast } from '../status/toasts';
import { libraryActionHandlers } from './actions';
import {
  libraryExportAction,
  libraryImportAction,
  restoreFromDriveHandler,
  shortcutSheetAction,
} from './extensions';
import { LibraryRootHeader } from './LibraryRootHeader';
import {
  MoveSheet,
  NameSheet,
  NewNotebookSheet,
  SmartViewSheet,
  TagsSheet,
  warmLibrarySheetsWhenIdle,
} from './lazySheets';
import { NotebookCard } from './NotebookCard';
import {
  createNotebook,
  duplicateNotebooks,
  quickNoteInput,
  recordRecent,
  type NewNotebook,
} from './operations';
import { notebookProblemSource } from './problems';
import { breadcrumbs, compareNotebooks, projectFolders } from './projection';
import { restoreTrashedNotebook } from './restore';
import { librarySearchProvider } from './search';
import { Sidebar } from './Sidebar';
// region B9b
import {
  evaluateSmartView,
  msUntilNextLocalMidnight,
  smartViewEditPatch,
  SmartViewsSidebarSection,
} from './smartViews';
import smartViewsStyles from './smartViews/SmartViews.module.css';
// endregion B9b
import {
  deleteFromTrash,
  emptyTrash,
  runTrashExpirySweep,
  sweepOnMount,
  trashDaysLeft,
} from './trash';
import { VirtualCollection } from './VirtualCollection';
import styles from './Library.module.css';

export { getLibraryActionHandlers, type LibraryActionHandlers } from './actions';
export {
  registerLibraryExportAction,
  registerLibraryImportAction,
  type LibraryImportKind,
  registerRestoreFromDriveHandler,
  registerShortcutSheetAction,
  registerThumbnailProvider,
} from './extensions';
export { registerNotebookProblemSource, type NotebookProblemSource } from './problems';
export { restoreTrashedNotebook } from './restore';
export { registerLibrarySearchProvider } from './search';
export { registerLibraryTemplates } from './templates';

interface Target {
  readonly kind: 'folder' | 'notebook';
  readonly id: string;
}
type Panel =
  | { kind: 'create' | 'newFolder' | 'emptyTrash' }
  | { kind: 'rename' | 'deleteFolder'; target: Target }
  | { kind: 'quarantine'; target: Target; anchorRect: AnchorRect }
  | { kind: 'move'; targets: readonly Target[] }
  | { kind: 'tags'; ids: readonly string[] }
  | { kind: 'deleteNow'; item: TrashItem }
  // region B9b
  | { kind: 'smartViewCreate' }
  | { kind: 'smartViewEdit' | 'smartViewRename' | 'smartViewDelete'; view: SmartViewRecord };
// endregion B9b

interface OpenMenu {
  readonly target: 'new' | 'more' | Target;
  readonly anchorRect: AnchorRect;
}

function rectOf(event: MouseEvent<HTMLElement>): AnchorRect {
  const r = event.currentTarget.getBoundingClientRect();
  return {
    left: r.left,
    top: r.top,
    right: r.right,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  };
}

function useDevice<K extends DeviceSettingKey>(key: K) {
  const { device } = useServices();
  return useSyncExternalStore(
    useCallback((listener) => device.subscribe(key, listener), [device, key]),
    () => device.get(key),
  );
}

const titleKeys = {
  library: 'nav.allNotebooks',
  starred: 'nav.starred',
  recent: 'nav.recent',
  trash: 'nav.trash',
} as const;
const sortKeys = {
  edited: 'library.sortEdited',
  created: 'library.sortCreated',
  title: 'library.sortTitle',
} as const;
const importLabels = {
  pdf: 'library.importPdf',
  images: 'library.importImages',
  notebook: 'library.importNotebook',
} as const;

/** One consistent read of everything the Library renders from `lib` (re-read on each accessor transaction, including sibling tabs). */
function readLibrary(lib: ReturnType<typeof useServices>['library']['accessor']) {
  return {
    folders: projectFolders(lib.folders.list()),
    active: lib.notebooks.list(),
    tags: lib.tags.list(),
    trashItems: lib.listTrash(),
    // region B9b
    smartViews: lib.smartViews.list(),
    // endregion B9b
  };
}

/** Mutable per-mount scratch state that never drives rendering. */
class Scratch {
  creating = false;
  dragging: Target | null = null;
  history: ReturnType<typeof createNotebookHistory> | null = null;
  searchOrigin: Route | null = null;
  searchFocusRequested = false;
  set<K extends 'creating' | 'dragging' | 'history' | 'searchOrigin' | 'searchFocusRequested'>(
    key: K,
    value: Scratch[K],
  ): void {
    (this as Scratch)[key] = value;
  }
}

function folderRoute(folderId: string | null): Route {
  return folderId === null ? { kind: 'library' } : { kind: 'library', folderId };
}

function errorToast() {
  showToast({ key: 'library.operationFailed', tone: 'danger' });
}

function action(run: () => void | Promise<void>): void {
  void Promise.resolve().then(run).catch(errorToast);
}

export default function Library({ route, router }: ScreenComponentProps) {
  const services = useServices();
  const { accessor: lib, doc } = services.library;
  const width = useWidthClass();
  const largeText = useLargeText();
  const compact = width === 'compact';
  const small = compact || width === 'medium';
  const pinned = sidebarModeFor(width, largeText) === 'pinned';
  const collapsed = useDevice('library.sidebarCollapsed');
  const view = useDevice('library.view');
  const sort = useDevice('library.sort');
  const recents = useDevice('library.recents');
  const dismissed = useDevice('library.recoveredDismissed');
  const problems = useSyncExternalStore(notebookProblemSource.subscribe, notebookProblemSource.get);
  const searchProvider = useSyncExternalStore(
    librarySearchProvider.subscribe,
    librarySearchProvider.get,
  );
  const imports = useSyncExternalStore(libraryImportAction.subscribe, libraryImportAction.get);
  const exportItems = useSyncExternalStore(libraryExportAction.subscribe, libraryExportAction.get);
  const driveRestore = useSyncExternalStore(
    restoreFromDriveHandler.subscribe,
    restoreFromDriveHandler.get,
  );
  const shortcuts = useSyncExternalStore(shortcutSheetAction.subscribe, shortcutSheetAction.get);
  const [drawer, setDrawer] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [panel, setPanel] = useState<Panel | null>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [busy, setBusy] = useState(false);
  const [mem] = useState(() => new Scratch());
  const searchId = useId();
  const drawerSearchId = useId();
  const announce = useAnnounce();
  const [snapshot, setSnapshot] = useState(() => readLibrary(lib));
  const [, refreshProblems] = useReducer((revision: number) => revision + 1, 0);

  useEffect(() => {
    return lib.observe(() => {
      setSnapshot(readLibrary(lib));
    });
  }, [lib]);
  // Fetch the sheet chunks at idle after the first render so the first open needs no network (P1 slice B), and again
  // when the network comes back after a warm-up failed offline (T9a).
  useEffect(() => warmLibrarySheetsWhenIdle(), []);
  useEffect(() => services.docStore.subscribe(refreshProblems), [services]);
  useEffect(() => problems?.subscribe(refreshProblems), [problems]);
  useEffect(() => {
    const history = createNotebookHistory({ docs: services.docStore, origins: services.origins });
    const detach = history.attach('lib', doc);
    mem.set('history', history);
    return () => {
      detach();
      history.destroy();
      mem.set('history', null);
    };
  }, [doc, services, mem]);

  const readOnly = services.model.isReadOnly('lib');
  const trash = route.kind === 'trash';
  useEffect(() => {
    if (!readOnly) action(() => sweepOnMount(services));
  }, [readOnly, services]);
  useEffect(() => {
    if (trash && !readOnly) action(() => runTrashExpirySweep(services));
  }, [trash, readOnly, services]);

  const { folders, active, tags, trashItems, smartViews } = snapshot;
  // region B9b
  const [, setDateTick] = useState(0);
  useEffect(() => {
    let timerId = 0;
    const scheduleMidnight = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        setDateTick((v) => v + 1);
        scheduleMidnight();
      }, msUntilNextLocalMidnight(services.clock.now()));
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        setDateTick((v) => v + 1);
      }
    };
    scheduleMidnight();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [services]);
  const nowMs = services.clock.now();
  const activeSmartView =
    route.kind === 'view' ? smartViews.find((sv) => sv.id === route.viewId) : undefined;
  const isMissingSmartView = route.kind === 'view' && activeSmartView === undefined;
  // endregion B9b
  const folderId =
    route.kind === 'library' && route.folderId && folders.byId.has(route.folderId)
      ? route.folderId
      : null;
  const folder = folderId === null ? undefined : folders.byId.get(folderId);
  const path = breadcrumbs(folders, folderId);
  const tagById = new Map(tags.map((tag) => [tag.id, tag]));
  const tag = route.kind === 'tag' ? tagById.get(route.tagId) : undefined;
  const query = route.kind === 'library' ? (route.query ?? '') : '';
  const term = query.trim().toLocaleLowerCase();
  const isSearching = term.length > 0;
  const title =
    folder?.name ??
    // region B9b
    (route.kind === 'view'
      ? (activeSmartView?.name ?? t('library.smartViewMissingTitle'))
      : // endregion B9b
        route.kind === 'tag'
        ? (tag?.name ?? t('nav.tags'))
        : route.kind in titleKeys
          ? t(titleKeys[route.kind as keyof typeof titleKeys])
          : t('nav.allNotebooks'));
  const sidebarPinned = pinned && !collapsed;
  const drawerOpen = !pinned && drawer;
  const starredCount = active.filter((entry) => entry.starred).length;
  const activeById = new Map(active.map((entry) => [entry.id, entry]));
  const notebooks =
    route.kind === 'recent'
      ? recents.flatMap(({ notebookId }) => {
          const entry = activeById.get(notebookId);
          return entry ? [entry] : [];
        })
      : // region B9b
        route.kind === 'view'
        ? activeSmartView
          ? evaluateSmartView(activeSmartView, active, { nowMs }).sort((a, b) =>
              compareNotebooks(a, b, sort),
            )
          : []
        : // endregion B9b
          active
            .filter((entry) => {
              if (trash) return false;
              if (isSearching) {
                const tagQuery = term.startsWith('#') ? term.slice(1) : term;
                return (
                  (!term.startsWith('#') && entry.title.toLocaleLowerCase().includes(term)) ||
                  entry.tags.some((id) =>
                    tagById.get(id)?.name.replace(/^#/, '').toLocaleLowerCase().includes(tagQuery),
                  )
                );
              }
              if (route.kind === 'tag') return entry.tags.includes(route.tagId);
              if (route.kind === 'starred') return entry.starred;
              if (folderId !== null) return entry.folder === folderId;
              return true;
            })
            .sort((a, b) => compareNotebooks(a, b, sort));
  const visibleFolders =
    route.kind === 'library' && !isSearching ? (folders.children.get(folderId) ?? []) : [];
  const selectedNotebooks = notebooks.filter((entry) => selected.has(entry.id));
  const signature = formatRoute(route);
  const mutable = !readOnly;

  useEffect(() => {
    // B10 (R13, named exception): a registered search provider makes its own announcement.
    if (!isSearching || searchProvider) return;
    const timer = window.setTimeout(() => {
      announce(
        notebooks.length === 1
          ? t('library.searchResultOne')
          : t('library.searchResults', { count: formatNumber(notebooks.length) }),
      );
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [announce, isSearching, searchProvider, query, notebooks.length]);

  function navigate(target: Route) {
    mem.set('searchOrigin', null);
    setDrawer(false);
    setSelected(new Set());
    setSelecting(false);
    setMenu(null);
    router.navigate(target);
  }

  function setQuery(value: string) {
    if (!value) {
      const prior = mem.searchOrigin ?? folderRoute(folderId);
      mem.set('searchOrigin', null);
      router.navigate(prior, { replace: true });
    } else if (!query) {
      mem.set('searchOrigin', route);
      router.navigate({ ...folderRoute(folderId), kind: 'library', query: value });
    } else {
      router.navigate(
        { ...(folderId === null ? {} : { folderId }), kind: 'library', query: value },
        { replace: true },
      );
    }
  }

  function toggleSidebar() {
    if (pinned) action(() => services.device.set('library.sidebarCollapsed', !collapsed));
    else setDrawer((open) => !open);
  }

  function focusSearch() {
    if (drawerOpen) {
      document.getElementById(drawerSearchId)?.focus();
    } else {
      const input = document.getElementById(searchId);
      if (input) input.focus();
      else {
        mem.set('searchFocusRequested', true);
        setDrawer(true);
      }
    }
  }

  useEffect(() => {
    if (drawerOpen && mem.searchFocusRequested) {
      document.getElementById(drawerSearchId)?.focus();
      mem.set('searchFocusRequested', false);
    }
  }, [drawerOpen, drawerSearchId, mem]);

  function commit<T>(label: string, write: () => T): T {
    const run = () => doc.transact(write, 'local');
    return mem.history?.run(label, undefined, run) ?? run();
  }

  function mutate(label: string, write: () => void): boolean {
    if (services.model.isReadOnly('lib')) return false;
    try {
      commit(label, () => {
        write();
        return true;
      });
      action(() => services.docStore.flush());
      return true;
    } catch {
      errorToast();
      return false;
    }
  }

  function isNotebookReadOnly(id: string) {
    return services.model.isReadOnly(notebookDocId(id)) || problems?.get(id)?.readOnly === true;
  }

  function openNotebook(notebookId: string, pageId?: string) {
    action(() => recordRecent(services, notebookId));
    navigate({ kind: 'editor', notebookId, ...(pageId === undefined ? {} : { pageId }) });
  }

  function create(input: NewNotebook) {
    if (mem.creating || services.model.isReadOnly('lib')) return;
    mem.set('creating', true);
    setBusy(true);
    action(async () => {
      try {
        const entry = await createNotebook(services, input, (write) =>
          commit(t('library.newNotebook'), write),
        );
        setPanel(null);
        if (router.current() === route) openNotebook(entry.id);
      } finally {
        mem.set('creating', false);
        setBusy(false);
      }
    });
  }

  function quickNote() {
    create(quickNoteInput(services, folderId));
  }

  useEffect(() => {
    return libraryActionHandlers.register({ focusSearch, toggleSidebar, quickNote });
  });

  function showPanel(next: Panel) {
    setDrawer(false);
    setPanel(next);
  }

  function startDrag(event: DragEvent<HTMLElement>, target: Target) {
    mem.set('dragging', target);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-nen-library-item', target.id);
  }

  function move(targets: readonly Target[], to: string | null): boolean {
    if (to !== null && !lib.folders.list().some((entry) => entry.id === to)) return false;
    if (
      targets.some(
        (target) =>
          target.kind === 'folder' &&
          (!canMoveFolder(folders.byId.values(), target.id, to) ||
            !lib.folders.canMove(target.id, to)),
      )
    )
      return false;
    mutate(t('library.moveToFolder'), () => {
      for (const target of targets) {
        if (target.kind === 'folder') {
          if (lib.folders.list().some((entry) => entry.id === target.id))
            lib.folders.move(target.id, to);
        } else if (activeById.has(target.id) && !isNotebookReadOnly(target.id)) {
          const entry = lib.notebooks.get(target.id);
          if (entry !== null && !isTrashed(entry)) lib.notebooks.move(target.id, to);
        }
      }
    });
    return true;
  }

  function drop(destination: FolderRecord) {
    const target = mem.dragging;
    mem.set('dragging', null);
    if (target !== null && !move([target], destination.id))
      showPanel({ kind: 'move', targets: [target] });
  }

  function search(id: string) {
    return (
      <SearchField
        id={id}
        label={t('library.searchLabel')}
        placeholder={t('library.searchPlaceholder')}
        value={query}
        onChange={setQuery}
        wrapperClassName={styles.search ?? ''}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && query) {
            event.stopPropagation();
            event.preventDefault();
            setQuery('');
          }
        }}
      />
    );
  }

  function toggleSelecting() {
    setSelected(new Set());
    setSelecting((value) => !value);
  }

  const context = { services, router, folderId };
  const menuTarget = menu?.target ?? null;
  const menuGroups: ContextMenuGroup[] = [];
  const menuTitle =
    menuTarget === 'new'
      ? t('library.newButton')
      : menuTarget === 'more' || menuTarget === null
        ? t('library.moreMenu')
        : t('library.optionsFor', {
            title:
              menuTarget.kind === 'folder'
                ? (folders.byId.get(menuTarget.id)?.name ?? '')
                : (activeById.get(menuTarget.id)?.title ?? ''),
          });

  if (menuTarget === 'new') {
    const items: ContextMenuItem[] = [
      {
        id: 'notebook',
        label: t('library.newNotebook'),
        icon: 'notebook-pen',
        disabled: !mutable,
        onSelect: () => {
          showPanel({ kind: 'create' });
        },
      },
      {
        id: 'quick',
        label: t('library.quickNote'),
        icon: 'sparkles',
        disabled: !mutable || busy,
        onSelect: quickNote,
      },
      {
        id: 'folder',
        label: t('library.newFolder'),
        icon: 'folder-plus',
        disabled: !mutable,
        onSelect: () => {
          showPanel({ kind: 'newFolder' });
        },
      },
    ];
    for (const kind of ['pdf', 'images', 'notebook'] as const) {
      const run = imports[kind];
      if (run)
        items.push({
          id: kind + '-import',
          label: t(importLabels[kind]),
          disabled: !mutable,
          onSelect: () => {
            action(() => run(context));
          },
        });
    }
    menuGroups.push({ id: 'new', items });
  }
  if (menuTarget === 'more') {
    const sortItems: ContextMenuItem[] = [
      ...(['edited', 'created', 'title'] as const).map((by) => ({
        id: by,
        label: t(sortKeys[by]),
        active: sort.by === by,
        onSelect: () => {
          action(() => services.device.set('library.sort', { ...sort, by }));
        },
      })),
      ...(['asc', 'desc'] as const).map((dir) => ({
        id: dir,
        label: t(dir === 'asc' ? 'library.sortAsc' : 'library.sortDesc'),
        active: sort.dir === dir,
        onSelect: () => {
          action(() => services.device.set('library.sort', { ...sort, dir }));
        },
      })),
    ];
    const viewItems: ContextMenuItem[] = (['grid', 'list'] as const).map((next) => ({
      id: next,
      label: t(next === 'grid' ? 'library.viewGrid' : 'library.viewList'),
      active: view === next,
      onSelect: () => {
        action(() => services.device.set('library.view', next));
      },
    }));
    const actionItems: ContextMenuItem[] = [
      {
        id: 'select',
        icon: 'check',
        label: t(selecting ? 'common.done' : 'library.select'),
        onSelect: toggleSelecting,
      },
      ...(shortcuts
        ? [
            {
              id: 'shortcuts',
              label: t('library.helpGestures'),
              onSelect: () => {
                action(() => shortcuts(context));
              },
            },
          ]
        : []),
    ];
    menuGroups.push(
      { id: 'sort', label: t('library.sortLabel'), items: sortItems },
      { id: 'view', label: t('library.viewGroupLabel'), items: viewItems },
      { id: 'actions', label: t('library.actionsGroupLabel'), items: actionItems },
    );
  }
  if (menuTarget !== null && typeof menuTarget !== 'string') {
    const target = menuTarget;
    const entry = target.kind === 'notebook' ? activeById.get(target.id) : undefined;
    const disabled = !mutable || (entry !== undefined && isNotebookReadOnly(entry.id));
    const items: ContextMenuItem[] = [
      {
        id: 'rename',
        label: t('library.rename'),
        disabled,
        onSelect: () => {
          showPanel({ kind: 'rename', target });
        },
      },
      {
        id: 'move',
        label: t('library.moveToFolder'),
        disabled,
        onSelect: () => {
          showPanel({ kind: 'move', targets: [target] });
        },
      },
    ];
    if (entry)
      items.push(
        {
          id: 'star',
          label: t(entry.starred ? 'library.unstar' : 'library.star'),
          icon: 'star',
          disabled,
          onSelect: () => {
            mutate(t(entry.starred ? 'library.unstar' : 'library.star'), () =>
              lib.notebooks.update(entry.id, { starred: !entry.starred }),
            );
          },
        },
        {
          id: 'tags',
          label: t('library.editTags'),
          disabled,
          onSelect: () => {
            showPanel({ kind: 'tags', ids: [entry.id] });
          },
        },
        {
          id: 'duplicate',
          label: t('library.duplicate'),
          disabled,
          onSelect: () => {
            action(() => duplicateNotebooks(services, [entry]));
          },
        },
      );
    if (entry && exportItems)
      items.push({
        id: 'export',
        label: t('library.exportShort'),
        onSelect: () => {
          action(() => exportItems(context, [entry.id]));
        },
      });
    items.push({
      id: 'trash',
      label: t('library.deleteToTrash'),
      icon: 'trash',
      disabled,
      danger: true,
      onSelect: () => {
        if (target.kind === 'folder') showPanel({ kind: 'deleteFolder', target });
        else
          mutate(t('library.deleteToTrash'), () => {
            lib.trash(target);
          });
      },
    });
    menuGroups.push({ id: 'options', items });
  }

  function emptyState() {
    if (isSearching)
      return (
        <EmptyState
          icon="search"
          title={t('library.emptySearchTitle', { query })}
          body={t('library.emptySearchBody')}
          actions={
            <Button
              onClick={() => {
                setQuery('');
              }}
            >
              {t('library.clearFilters')}
            </Button>
          }
        />
      );
    if (route.kind === 'starred')
      return (
        <EmptyState
          icon="star"
          title={t('library.emptyStarredTitle')}
          body={t('library.emptyStarredBody')}
        />
      );
    if (route.kind === 'recent')
      return (
        <EmptyState
          icon="clock"
          title={t('library.emptyRecentTitle')}
          body={t('library.emptyRecentBody')}
        />
      );
    if (route.kind === 'tag')
      return (
        <EmptyState
          icon="tag"
          title={t('library.emptyTagTitle')}
          body={t('library.emptyTagBody')}
        />
      );
    // region B9b
    if (isMissingSmartView)
      return (
        <EmptyState
          icon="list-filter"
          title={t('library.smartViewMissingTitle')}
          body={t('library.smartViewMissingBody')}
          actions={
            <Button
              variant="primary"
              onClick={() => {
                navigate({ kind: 'library' });
              }}
            >
              {t('nav.allNotebooks')}
            </Button>
          }
        />
      );
    if (route.kind === 'view' && activeSmartView !== undefined)
      return (
        <EmptyState
          icon="list-filter"
          title={t('library.emptySmartViewTitle')}
          body={t('library.emptySmartViewBody')}
          actions={
            <Button
              disabled={!mutable}
              onClick={() => {
                showPanel({ kind: 'smartViewEdit', view: activeSmartView });
              }}
            >
              {t('library.editSmartView')}
            </Button>
          }
        />
      );
    // endregion B9b
    return (
      <EmptyState
        icon={folder ? 'folder-open' : 'notebook-pen'}
        title={t(folder ? 'library.emptyFolderTitle' : 'library.firstRunTitle')}
        body={
          folder
            ? t(imports.pdf ? 'library.emptyFolderBody' : 'library.emptyFolderNoImport')
            : t(driveRestore ? 'library.firstRunBody' : 'library.emptyShellBody')
        }
        actions={
          <>
            <Button
              variant="primary"
              icon="plus"
              disabled={!mutable}
              onClick={() => {
                showPanel({ kind: 'create' });
              }}
            >
              {t('library.newNotebook')}
            </Button>
            {folder && imports.pdf && (
              <Button
                disabled={!mutable}
                onClick={() => {
                  action(() => imports.pdf?.(context));
                }}
              >
                {t('library.importPdf')}
              </Button>
            )}
            {!folder && driveRestore && (
              <Button
                onClick={() => {
                  action(() => driveRestore(context));
                }}
              >
                {t('sync.restoreFromDrive')}
              </Button>
            )}
          </>
        }
      />
    );
  }

  const closePanel = () => {
    setPanel(null);
  };
  const panelId = panel && 'target' in panel ? panel.target.id : null;
  const panelFolder = panelId === null ? undefined : folders.byId.get(panelId);
  const panelNotebook = panelId === null ? undefined : activeById.get(panelId);
  const batchDisabled =
    !mutable ||
    selectedNotebooks.length === 0 ||
    selectedNotebooks.some((entry) => isNotebookReadOnly(entry.id));

  function renderPanel() {
    if (!panel) return null;
    switch (panel.kind) {
      case 'create':
        return (
          <NewNotebookSheet
            services={services}
            folders={folders}
            folderId={folderId}
            compact={small}
            busy={busy}
            onCreate={create}
            close={closePanel}
          />
        );
      case 'newFolder':
        return (
          <NameSheet
            title={t('library.newFolderTitle')}
            label={t('library.folderNameLabel')}
            value=""
            confirm={t('library.createFolder')}
            close={closePanel}
            onSave={(name) => {
              mutate(t('library.newFolder'), () => lib.folders.create({ name, parent: folderId }));
              closePanel();
            }}
          />
        );
      case 'rename': {
        const name = panelFolder?.name ?? panelNotebook?.title;
        if (name === undefined) return null;
        return (
          <NameSheet
            title={t(panelFolder ? 'library.renameFolderTitle' : 'library.renameTitle')}
            label={t(panelFolder ? 'library.folderNameLabel' : 'newNotebook.nameLabel')}
            value={name}
            confirm={t('common.save')}
            close={closePanel}
            onSave={(value) => {
              mutate(t('library.rename'), () => {
                if (panel.target.kind === 'folder')
                  lib.folders.update(panel.target.id, { name: value });
                else if (!isNotebookReadOnly(panel.target.id))
                  lib.notebooks.update(panel.target.id, { title: value });
              });
              closePanel();
            }}
          />
        );
      }
      case 'move':
        return (
          <MoveSheet
            title={t('library.moveToFolder')}
            folders={folders}
            initial={folderId}
            close={closePanel}
            onMove={(to) => {
              if (!move(panel.targets, to)) return false;
              closePanel();
              setSelected(new Set());
              return true;
            }}
          />
        );
      case 'tags': {
        const entries = panel.ids.flatMap((id) => {
          const entry = activeById.get(id);
          return entry ? [entry] : [];
        });
        const initial = tags.filter(
          (tag) => entries.length > 0 && entries.every((entry) => entry.tags.includes(tag.id)),
        );
        const single = entries.length === 1 ? entries[0] : undefined;
        return (
          <TagsSheet
            initial={initial.map((tag) => tag.name.replace(/^#/, ''))}
            title={
              single ? t('library.editTagsFor', { title: single.title }) : t('library.editTags')
            }
            close={closePanel}
            onSave={(names) => {
              mutate(t('library.editTags'), () => {
                const byName = new Map(
                  lib.tags
                    .list()
                    .map((tag) => [tag.name.replace(/^#/, '').toLocaleLowerCase(), tag]),
                );
                const desired = new Set(
                  names.map(
                    (name) =>
                      (byName.get(name.toLocaleLowerCase()) ?? lib.tags.create({ name })).id,
                  ),
                );
                for (const entry of entries) {
                  if (isNotebookReadOnly(entry.id)) continue;
                  for (const tag of initial)
                    if (!desired.has(tag.id)) lib.notebooks.removeTag(entry.id, tag.id);
                  for (const id of desired) lib.notebooks.addTag(entry.id, id);
                }
              });
              closePanel();
            }}
          />
        );
      }
      case 'deleteFolder': {
        if (panelFolder === undefined) return null;
        const count = active.filter((entry) =>
          breadcrumbs(folders, entry.folder).some((ancestor) => ancestor.id === panelFolder.id),
        ).length;
        const params = { folder: panelFolder.name };
        return (
          <Dialog
            open
            destructive
            title={
              count === 0
                ? t('library.deleteFolderTitleEmpty', params)
                : count === 1
                  ? t('library.deleteFolderTitleOne', params)
                  : t('library.deleteFolderTitle', { ...params, count: formatNumber(count) })
            }
            body={
              count === 0
                ? t('library.deleteFolderBodyEmpty')
                : count === 1
                  ? t('library.deleteFolderBodyOne')
                  : t('library.deleteFolderBody', { count: formatNumber(count) })
            }
            confirmLabel={t('library.deleteToTrash')}
            onClose={closePanel}
            onConfirm={() => {
              mutate(t('library.deleteToTrash'), () => {
                lib.trash(panel.target);
              });
            }}
          />
        );
      }
      case 'deleteNow': {
        const item = panel.item;
        return (
          <Dialog
            open
            destructive
            title={t('library.deleteNowTitle', {
              title: item.kind === 'folder' ? item.entry.name : item.entry.title,
            })}
            body={t('library.deleteNowBody')}
            confirmLabel={t('library.deleteNow')}
            onClose={closePanel}
            onConfirm={() => {
              action(() => deleteFromTrash(services, item));
            }}
          />
        );
      }
      case 'emptyTrash':
        return (
          <Dialog
            open
            destructive
            title={t('library.emptyTrashConfirmTitle')}
            body={tPlural(
              trashItems.length,
              { one: 'library.emptyTrashConfirmBodyOne', other: 'library.emptyTrashConfirmBody' },
              { count: formatNumber(trashItems.length) },
            )}
            confirmLabel={t('library.emptyTrash')}
            onClose={closePanel}
            onConfirm={() => {
              action(() => emptyTrash(services));
            }}
          />
        );
      // region B9b
      case 'smartViewCreate':
        return (
          <SmartViewSheet
            tags={tags}
            activeNotebooks={active}
            nowMs={nowMs}
            onClose={closePanel}
            onSave={(val) => {
              let createdId = '';
              mutate(t('library.undoCreateSmartView'), () => {
                createdId = lib.smartViews.create(val).id;
              });
              closePanel();
              if (createdId !== '') {
                navigate({ kind: 'view', viewId: createdId });
              }
            }}
          />
        );
      case 'smartViewEdit':
        return (
          <SmartViewSheet
            initial={panel.view}
            tags={tags}
            activeNotebooks={active}
            nowMs={nowMs}
            onClose={closePanel}
            onSave={(val) => {
              const patch = smartViewEditPatch(panel.view, val);
              if (Object.keys(patch).length > 0) {
                mutate(t('library.undoUpdateSmartView'), () => {
                  lib.smartViews.update(panel.view.id, patch);
                });
              }
              closePanel();
            }}
          />
        );
      case 'smartViewRename':
        return (
          <NameSheet
            title={t('library.renameSmartViewTitle')}
            label={t('library.smartViewNameLabel')}
            value={panel.view.name}
            confirm={t('common.save')}
            close={closePanel}
            onSave={(value) => {
              mutate(t('library.undoRenameSmartView'), () => {
                lib.smartViews.update(panel.view.id, { name: value });
              });
              closePanel();
            }}
          />
        );
      case 'smartViewDelete':
        return (
          <Dialog
            open
            destructive
            title={t('library.deleteSmartViewTitle')}
            body={t('library.deleteSmartViewBody', { name: panel.view.name })}
            confirmLabel={t('common.delete')}
            onClose={closePanel}
            onConfirm={() => {
              const deletedId = panel.view.id;
              const ok = mutate(t('library.undoDeleteSmartView'), () => {
                lib.smartViews.delete(deletedId);
              });
              if (ok && route.kind === 'view' && route.viewId === deletedId) {
                router.navigate({ kind: 'library' }, { replace: true });
              }
            }}
          />
        );
      // endregion B9b
      case 'quarantine':
        if (panelNotebook === undefined) return null;
        return (
          <Popover
            open
            title={t('sync.quarantinedTitle', { title: panelNotebook.title })}
            anchorRect={panel.anchorRect}
            compact={compact}
            hand={services.device.get('handedness')}
            onClose={closePanel}
          >
            <p className={styles.popoverBody}>{t('sync.quarantinedBody')}</p>
            {problems?.retry ? (
              <div className={styles.popoverActions}>
                <Button
                  onClick={() => {
                    action(() => problems.retry?.(panelNotebook.id));
                    closePanel();
                  }}
                >
                  {t('sync.retryNow')}
                </Button>
              </div>
            ) : null}
          </Popover>
        );
    }
  }

  const sidebar = (overlay: boolean) => (
    <Sidebar
      overlay={overlay}
      route={route}
      folders={folders}
      tags={tags}
      counts={{ library: active.length, starred: starredCount, trash: trashItems.length }}
      navigate={navigate}
      search={search(overlay ? drawerSearchId : searchId)}
      close={() => {
        setDrawer(false);
      }}
      newFolder={
        mutable
          ? () => {
              showPanel({ kind: 'newFolder' });
            }
          : undefined
      }
      drop={mutable ? drop : undefined}
      // region B9b
      smartViews={
        <SmartViewsSidebarSection
          smartViews={smartViews}
          activeNotebooks={active}
          nowMs={nowMs}
          route={route}
          readOnly={!mutable}
          navigate={navigate}
          onCreate={() => {
            showPanel({ kind: 'smartViewCreate' });
          }}
          onEdit={(sv) => {
            showPanel({ kind: 'smartViewEdit', view: sv });
          }}
          onRename={(sv) => {
            showPanel({ kind: 'smartViewRename', view: sv });
          }}
          onDelete={(sv) => {
            showPanel({ kind: 'smartViewDelete', view: sv });
          }}
        />
      }
      // endregion B9b
    />
  );

  return (
    <div
      className={styles.shell}
      data-sidebar={sidebarPinned ? 'pinned' : undefined}
      onDragEnd={() => {
        mem.set('dragging', null);
      }}
    >
      {sidebarPinned && sidebar(false)}
      <div className={styles.content} inert={drawerOpen}>
        <LibraryRootHeader
          title={title}
          compact={compact}
          pinned={sidebarPinned}
          showWordmark={!sidebarPinned}
          leadingSlot={
            <IconButton
              icon={sidebarPinned ? 'panel-left-close' : 'panel-left'}
              label={t(sidebarPinned ? 'library.closeSidebar' : 'library.openSidebar')}
              aria-expanded={sidebarPinned || drawerOpen}
              onClick={toggleSidebar}
            />
          }
          syncSlot={
            !sidebarPinned && (
              <Slot name="library.sync" presentation={small ? 'icon' : 'chipFull'} />
            )
          }
          actionsSlot={
            <>
              {!trash && (
                <IconButton
                  icon="ellipsis"
                  label={t('library.moreMenu')}
                  aria-haspopup="menu"
                  onClick={(event) => {
                    setMenu({ target: 'more', anchorRect: rectOf(event) });
                  }}
                />
              )}
              {!trash && (
                <Button
                  pill
                  variant="primary"
                  icon="plus"
                  aria-haspopup="menu"
                  disabled={!mutable}
                  onClick={(event) => {
                    setMenu({ target: 'new', anchorRect: rectOf(event) });
                  }}
                >
                  {t('library.newButton')}
                </Button>
              )}
            </>
          }
        />
        <main
          id="main-content"
          tabIndex={-1}
          aria-label={t('a11y.notebooksMain')}
          className={styles.main}
        >
          {!sidebarPinned && !trash && <div className={styles.searchRow}>{search(searchId)}</div>}
          {readOnly && (
            <SafetyBanner
              variant={{
                kind: 'notice',
                id: 'library.readOnly',
                tone: 'info',
                icon: 'lock',
                title: t('library.readOnlyLibrary'),
                role: 'status',
              }}
            />
          )}
          {path.length > 0 && (
            <nav className={styles.breadcrumbs} aria-label={t('library.breadcrumbLabel')}>
              <a
                href={formatRoute({ kind: 'library' })}
                onClick={(event) => {
                  event.preventDefault();
                  navigate({ kind: 'library' });
                }}
              >
                {compact && <Icon name="chevron-left" size="sm" />}
                {t('nav.allNotebooks')}
              </a>
              {!compact &&
                path.map((part, index) => (
                  <span key={part.id}>
                    <Icon name="chevron-right" size="sm" />
                    {index === path.length - 1 ? (
                      <span aria-current="page">{part.name}</span>
                    ) : (
                      <a
                        href={formatRoute(folderRoute(part.id))}
                        onClick={(event) => {
                          event.preventDefault();
                          navigate(folderRoute(part.id));
                        }}
                      >
                        {part.name}
                      </a>
                    )}
                  </span>
                ))}
            </nav>
          )}
          {tag && (
            <TagChip
              label={'#' + tag.name.replace(/^#/, '')}
              selected
              onRemove={() => {
                navigate({ kind: 'library' });
              }}
              removeLabel={t('library.removeTagFilter')}
            />
          )}
          {trash ? (
            <>
              <div className={styles.trashNotice}>
                <p>{t('library.trashNotice')}</p>
                <Button
                  variant="danger"
                  disabled={!mutable || trashItems.length === 0}
                  onClick={() => {
                    showPanel({ kind: 'emptyTrash' });
                  }}
                >
                  {t('library.emptyTrash')}
                </Button>
              </div>
              {trashItems.length === 0 ? (
                <EmptyState
                  icon="trash"
                  title={t('library.trashEmptyTitle')}
                  body={t('library.trashEmptyBody')}
                />
              ) : (
                <ul className={styles.list}>
                  {trashItems.map((item) => {
                    const name = item.kind === 'folder' ? item.entry.name : item.entry.title;
                    const days = trashDaysLeft(
                      item.entry.deletedAt?.ms ?? services.clock.now(),
                      services.clock.now(),
                    );
                    return (
                      <li key={item.kind + item.id} className={styles.trashRow}>
                        <Icon name={item.kind === 'folder' ? 'folder' : 'notebook'} />
                        <strong>{name}</strong>
                        <span
                          className={styles.problemBadge}
                          data-tone={days <= 3 ? 'danger' : 'warning'}
                        >
                          {days === 0
                            ? t('library.trashLessThanDay')
                            : days === 1
                              ? t('library.trashDaysLeftOne')
                              : t('library.trashDaysLeft', { days: formatNumber(days) })}
                        </span>
                        <div className={styles.chips}>
                          <Button
                            aria-label={t('library.restoreA11y', { title: name })}
                            disabled={!mutable}
                            onClick={() => {
                              if (item.kind === 'notebook')
                                action(() => restoreTrashedNotebook(services, item.id));
                              else
                                mutate(t('library.restore'), () => {
                                  const parent = item.entry.parent;
                                  lib.restore(item);
                                  if (parent !== null && !folders.byId.has(parent))
                                    lib.folders.move(item.id, null);
                                });
                            }}
                          >
                            {t('library.restore')}
                          </Button>
                          <Button
                            aria-label={t('library.deleteNowA11y', { title: name })}
                            variant="danger"
                            disabled={!mutable}
                            onClick={() => {
                              showPanel({ kind: 'deleteNow', item });
                            }}
                          >
                            {t('library.deleteNow')}
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          ) : (
            <>
              {/* region B9b */}
              {activeSmartView !== undefined && (
                <div className={smartViewsStyles.filterBar}>
                  <div className={smartViewsStyles.filterPills}>
                    {activeSmartView.tags.map((tid) => (
                      <span key={tid} className={smartViewsStyles.filterPill}>
                        #
                        {tagById.get(tid)?.name.replace(/^#/, '') ??
                          t('library.smartViewDeletedTag')}
                      </span>
                    ))}
                    {activeSmartView.starred !== null && (
                      <span className={smartViewsStyles.filterPill}>
                        {t(
                          activeSmartView.starred
                            ? 'library.smartViewStarredOnly'
                            : 'library.smartViewUnstarredOnly',
                        )}
                      </span>
                    )}
                    {activeSmartView.dateField !== null && activeSmartView.datePreset !== null && (
                      <span className={smartViewsStyles.filterPill}>
                        {t(
                          activeSmartView.dateField === 'edited'
                            ? 'library.smartViewDateEdited'
                            : 'library.smartViewDateCreated',
                        )}
                        {': '}
                        {activeSmartView.datePreset === 'custom'
                          ? `${activeSmartView.dateFrom ?? '…'} – ${activeSmartView.dateTo ?? '…'}`
                          : t(
                              activeSmartView.datePreset === 'today'
                                ? 'library.smartViewDateToday'
                                : activeSmartView.datePreset === 'last7d'
                                  ? 'library.smartViewDateLast7d'
                                  : 'library.smartViewDateLast30d',
                            )}
                      </span>
                    )}
                  </div>
                  <div className={smartViewsStyles.filterActions}>
                    <Button
                      icon="list-filter"
                      variant="secondary"
                      disabled={!mutable}
                      onClick={() => {
                        showPanel({ kind: 'smartViewEdit', view: activeSmartView });
                      }}
                    >
                      {t('library.editSmartView')}
                    </Button>
                    <Button
                      icon="pencil"
                      variant="ghost"
                      disabled={!mutable}
                      onClick={() => {
                        showPanel({ kind: 'smartViewRename', view: activeSmartView });
                      }}
                    >
                      {t('library.rename')}
                    </Button>
                    <Button
                      icon="trash"
                      variant="ghost"
                      disabled={!mutable}
                      onClick={() => {
                        showPanel({ kind: 'smartViewDelete', view: activeSmartView });
                      }}
                    >
                      {t('common.delete')}
                    </Button>
                  </div>
                </div>
              )}
              {/* endregion B9b */}
              {!small && (
                <div className={styles.toolbar}>
                  <Button
                    variant="ghost"
                    icon="arrow-up-down"
                    aria-haspopup="menu"
                    onClick={(event) => {
                      setMenu({ target: 'more', anchorRect: rectOf(event) });
                    }}
                  >
                    {t(sortKeys[sort.by])}
                  </Button>
                  <IconButton
                    icon={view === 'grid' ? 'list' : 'layout-grid'}
                    label={t(view === 'grid' ? 'library.viewList' : 'library.viewGrid')}
                    onClick={() => {
                      action(() =>
                        services.device.set('library.view', view === 'grid' ? 'list' : 'grid'),
                      );
                    }}
                  />
                  <Button
                    icon="check"
                    variant={selecting ? 'secondary' : 'ghost'}
                    onClick={toggleSelecting}
                  >
                    {t(selecting ? 'common.done' : 'library.select')}
                  </Button>
                </div>
              )}
              {selecting && (
                <div className={styles.batch}>
                  <span>
                    {selectedNotebooks.length === 0
                      ? t('library.selectEmptyHint')
                      : t('library.selectedCount', {
                          count: formatNumber(selectedNotebooks.length),
                        })}
                  </span>
                  <Button
                    disabled={batchDisabled}
                    onClick={() => {
                      showPanel({
                        kind: 'move',
                        targets: selectedNotebooks.map(({ id }) => ({ kind: 'notebook', id })),
                      });
                    }}
                  >
                    {t('library.moveShort')}
                  </Button>
                  <Button
                    disabled={batchDisabled}
                    onClick={() => {
                      showPanel({ kind: 'tags', ids: selectedNotebooks.map(({ id }) => id) });
                    }}
                  >
                    {t('library.tagShort')}
                  </Button>
                  <Button
                    disabled={batchDisabled}
                    onClick={() => {
                      action(() => duplicateNotebooks(services, selectedNotebooks));
                    }}
                  >
                    {t('library.duplicate')}
                  </Button>
                  {exportItems && (
                    <Button
                      disabled={selectedNotebooks.length === 0}
                      onClick={() => {
                        action(() =>
                          exportItems(
                            context,
                            selectedNotebooks.map(({ id }) => id),
                          ),
                        );
                      }}
                    >
                      {t('library.exportShort')}
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    disabled={batchDisabled}
                    onClick={() => {
                      mutate(t('library.deleteToTrash'), () => {
                        for (const entry of selectedNotebooks) lib.trash(entry.id);
                      });
                      setSelected(new Set());
                    }}
                  >
                    {t('library.deleteToTrash')}
                  </Button>
                </div>
              )}
              {visibleFolders.length > 0 && (
                <ul className={styles.folderTiles}>
                  {visibleFolders.map((entry) => {
                    const target = { kind: 'folder', id: entry.id } as const;
                    const notebookCount = active.filter((item) => item.folder === entry.id).length;
                    return (
                      <li
                        key={entry.id}
                        className={styles.folderTile}
                        draggable={mutable}
                        onDragStart={(event) => {
                          startDrag(event, target);
                        }}
                        onDragOver={
                          mutable
                            ? (event) => {
                                event.preventDefault();
                              }
                            : undefined
                        }
                        onDrop={
                          mutable
                            ? (event) => {
                                event.preventDefault();
                                drop(entry);
                              }
                            : undefined
                        }
                      >
                        <a
                          href={formatRoute(folderRoute(entry.id))}
                          className={styles.folderLink}
                          onClick={(event) => {
                            event.preventDefault();
                            navigate(folderRoute(entry.id));
                          }}
                        >
                          <Icon name="folder" />
                          <span>
                            <strong>{entry.name}</strong>
                            <small>
                              {tPlural(
                                notebookCount,
                                { one: 'library.notebookCountOne', other: 'library.notebookCount' },
                                { count: formatNumber(notebookCount) },
                              )}
                            </small>
                          </span>
                          <Icon name="chevron-right" size="sm" />
                        </a>
                        <IconButton
                          icon="ellipsis"
                          label={t('library.optionsFor', { title: entry.name })}
                          aria-haspopup="menu"
                          onClick={(event) => {
                            setMenu({ target, anchorRect: rectOf(event) });
                          }}
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
              {isSearching && searchProvider ? (
                (() => {
                  const Results = searchProvider;
                  return <Results query={query} open={openNotebook} />;
                })()
              ) : notebooks.length === 0 && visibleFolders.length === 0 ? (
                emptyState()
              ) : (
                <VirtualCollection
                  key={signature}
                  entries={notebooks}
                  view={view}
                  render={(entry) => {
                    const target = { kind: 'notebook', id: entry.id } as const;
                    const canEdit = mutable && !isNotebookReadOnly(entry.id);
                    const crossFolder =
                      folderId === null || isSearching || route.kind !== 'library';
                    const folderName =
                      crossFolder && entry.folder !== null
                        ? folders.byId.get(entry.folder)?.name
                        : undefined;
                    return (
                      <NotebookCard
                        entry={entry}
                        tags={tagById}
                        now={services.clock.now()}
                        view={view}
                        folderName={folderName}
                        problems={{
                          ...problems?.get(entry.id),
                          readOnly: isNotebookReadOnly(entry.id),
                        }}
                        recovered={
                          entry.recoveredFrom !== undefined && !dismissed.includes(entry.id)
                        }
                        selected={selecting ? selected.has(entry.id) : undefined}
                        open={(event: MouseEvent) => {
                          if (
                            !selecting &&
                            (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
                          )
                            return;
                          event.preventDefault();
                          if (selecting)
                            setSelected((previous) => {
                              const next = new Set(previous);
                              if (next.has(entry.id)) next.delete(entry.id);
                              else next.add(entry.id);
                              return next;
                            });
                          else openNotebook(entry.id);
                        }}
                        options={(event) => {
                          setMenu({ target, anchorRect: rectOf(event) });
                        }}
                        keep={() => {
                          action(() =>
                            services.device.set('library.recoveredDismissed', [
                              ...services.device.get('library.recoveredDismissed'),
                              entry.id,
                            ]),
                          );
                        }}
                        move={
                          canEdit
                            ? () => {
                                showPanel({ kind: 'move', targets: [target] });
                              }
                            : undefined
                        }
                        quarantine={(event) => {
                          showPanel({ kind: 'quarantine', target, anchorRect: rectOf(event) });
                        }}
                        drag={
                          canEdit && !selecting
                            ? (event) => {
                                startDrag(event, target);
                              }
                            : undefined
                        }
                      />
                    );
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>
      {drawerOpen && sidebar(true)}
      {menu !== null && menuGroups.length > 0 && (
        <Popover
          open
          anchorRect={menu.anchorRect}
          title={menuTitle}
          showHeader={false}
          compact={compact}
          hand={services.device.get('handedness')}
          className={styles.menuPopover ?? ''}
          onClose={() => {
            setMenu(null);
          }}
        >
          <ContextMenu
            open
            inline
            label={menuTitle}
            groups={menuGroups}
            className={styles.menuInPopover ?? ''}
            onClose={() => {
              setMenu(null);
            }}
          />
        </Popover>
      )}
      {renderPanel()}
    </div>
  );
}
