import { describe, expect, it, vi } from 'vitest';
import { createActionRegistry, type ActionContext, type ActionRegistry } from '@/engine/actions';
import type { LibraryActionHandlers } from '../library/actions';
import {
  APP_ACTION_IDS,
  FIND_ACTION_ID,
  // region B10
  FIND_IN_NOTEBOOK_ACTION_ID,
  // endregion B10
  QUICK_NOTE_ACTION_ID,
  registerAppActions,
  SHORTCUTS_ACTION_ID,
  SIDEBAR_ACTION_ID,
  type LibraryHandlersSource,
} from './appActions';

const LIBRARY: ActionContext = { screen: 'library', source: 'keyboard' };
const EDITOR: ActionContext = { screen: 'editor', source: 'keyboard' };

/** B9's `libraryActionHandlers` seam: `set` mounts or unmounts the Library's handlers and notifies. */
function librarySeam() {
  let current: LibraryActionHandlers | null = null;
  const listeners = new Set<() => void>();
  const source: LibraryHandlersSource = {
    get: () => current,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    source,
    listeners,
    set(next: LibraryActionHandlers | null): void {
      current = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

function handlers() {
  return { focusSearch: vi.fn(), toggleSidebar: vi.fn(), quickNote: vi.fn() };
}

function setup() {
  const actions = createActionRegistry({ strict: true });
  const library = librarySeam();
  const toggleShortcuts = vi.fn();
  const dispose = registerAppActions({ actions, library: library.source, toggleShortcuts });
  return { actions, library, toggleShortcuts, dispose };
}

describe('[GEST-4] registerAppActions', () => {
  it('registers the four PRD §6.3 app actions with their chords', () => {
    const { actions } = setup();
    expect(APP_ACTION_IDS).toEqual([
      SHORTCUTS_ACTION_ID,
      FIND_ACTION_ID,
      SIDEBAR_ACTION_ID,
      QUICK_NOTE_ACTION_ID,
    ]);
    const shape = APP_ACTION_IDS.map((id) => {
      const action = actions.get(id);
      return [id, action?.shortcuts, action?.inEditable];
    });
    expect(shape).toEqual([
      ['help.shortcuts', [{ key: '/', mod: true }], true],
      ['find.open', [{ key: 'f', mod: true }], true],
      ['view.sidebarToggle', [{ key: '\\', mod: true }], true],
      ['notebook.new', [{ key: 'n', mod: true }], false],
    ]);
    for (const id of APP_ACTION_IDS) expect(actions.get(id)?.title).not.toBe('');
  });

  it('opens the shortcuts overlay from any screen', async () => {
    const { actions, toggleShortcuts } = setup();
    expect(await actions.invoke(SHORTCUTS_ACTION_ID, EDITOR)).toBe(true);
    expect(await actions.invoke(SHORTCUTS_ACTION_ID, LIBRARY)).toBe(true);
    expect(toggleShortcuts).toHaveBeenCalledTimes(2);
  });

  it('runs find, sidebar and quick note only on the Library while it has mounted its handlers', async () => {
    const { actions, library } = setup();
    const h = handlers();
    const library3 = [FIND_ACTION_ID, SIDEBAR_ACTION_ID, QUICK_NOTE_ACTION_ID] as const;

    for (const id of library3) expect(await actions.invoke(id, LIBRARY)).toBe(false);

    library.set(h);
    for (const id of library3) expect(await actions.invoke(id, EDITOR)).toBe(false);
    expect(h.focusSearch).not.toHaveBeenCalled();

    for (const id of library3) expect(await actions.invoke(id, LIBRARY)).toBe(true);
    expect(h.focusSearch).toHaveBeenCalledTimes(1);
    expect(h.toggleSidebar).toHaveBeenCalledTimes(1);
    expect(h.quickNote).toHaveBeenCalledTimes(1);

    library.set(null);
    for (const id of library3) expect(await actions.invoke(id, LIBRARY)).toBe(false);
  });

  it('tells registry subscribers when the Library mounts or unmounts its handlers', () => {
    const { actions, library } = setup();
    const changed = vi.fn();
    actions.subscribe(changed);
    library.set(handlers());
    library.set(null);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('unregisters every action and drops its Library subscription on dispose, once', () => {
    const { actions, library, dispose } = setup();
    expect(library.listeners.size).toBe(1);
    dispose();
    expect(APP_ACTION_IDS.map((id) => actions.get(id))).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(library.listeners.size).toBe(0);
    dispose();
    // The ids are free again: a second registration does not throw in a strict registry.
    const again = registerAppActions({
      actions,
      library: library.source,
      toggleShortcuts: vi.fn(),
    });
    expect(actions.get(SHORTCUTS_ACTION_ID)).toBeDefined();
    again();
  });
});

// region B10
/** B10's `find.inNotebook` as the find extension registers it while an editor is mounted (no chord). */
function findInNotebook(actions: ActionRegistry, enabled: () => boolean = () => true) {
  const run = vi.fn();
  const off = actions.register({
    id: FIND_IN_NOTEBOOK_ACTION_ID,
    title: 'Find in notebook',
    group: 'find',
    enabled,
    run,
  });
  return { run, off };
}

describe('[SRCH-1] find.open in the editor (B10 ruling R8)', () => {
  it('runs find.inNotebook in the editor only while it is registered and enabled', async () => {
    const { actions } = setup();
    expect(actions.get(FIND_ACTION_ID)?.enabled(EDITOR)).toBe(false);

    let enabled = false;
    const find = findInNotebook(actions, () => enabled);
    expect(actions.get(FIND_ACTION_ID)?.enabled(EDITOR)).toBe(false);
    expect(await actions.invoke(FIND_ACTION_ID, EDITOR)).toBe(false);

    enabled = true;
    expect(actions.get(FIND_ACTION_ID)?.enabled(EDITOR)).toBe(true);
    expect(await actions.invoke(FIND_ACTION_ID, EDITOR)).toBe(true);
    expect(find.run).toHaveBeenCalledTimes(1);
    expect(find.run.mock.calls[0]?.[0]).toEqual(EDITOR);

    find.off();
    expect(actions.get(FIND_ACTION_ID)?.enabled(EDITOR)).toBe(false);
    expect(await actions.invoke(FIND_ACTION_ID, EDITOR)).toBe(false);
    expect(find.run).toHaveBeenCalledTimes(1);
  });

  it('keeps the Library branch: the Library focuses its search and never runs find.inNotebook', async () => {
    const { actions, library } = setup();
    const find = findInNotebook(actions);
    expect(await actions.invoke(FIND_ACTION_ID, LIBRARY)).toBe(false);

    const h = handlers();
    library.set(h);
    expect(await actions.invoke(FIND_ACTION_ID, LIBRARY)).toBe(true);
    expect(h.focusSearch).toHaveBeenCalledTimes(1);
    expect(find.run).not.toHaveBeenCalled();

    // In the editor the find bar answers, not the Library's handlers.
    expect(await actions.invoke(FIND_ACTION_ID, EDITOR)).toBe(true);
    expect(find.run).toHaveBeenCalledTimes(1);
    expect(h.focusSearch).toHaveBeenCalledTimes(1);
  });

  it('stays the only ⌘F binding', () => {
    const { actions } = setup();
    findInNotebook(actions);
    const chordF = actions
      .list()
      .filter((a) => a.shortcuts?.some((s) => s.key === 'f' && s.mod === true) === true)
      .map((a) => a.id);
    expect(chordF).toEqual([FIND_ACTION_ID]);
  });
});
// endregion B10
