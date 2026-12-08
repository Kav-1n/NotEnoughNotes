/**
 * The app-level actions B12 registers in `services.actions` (B12 item 6, PRD §6.3): the `Gestures & shortcuts`
 * overlay (`⌘/`) and the Library's find (`⌘F`), sidebar (`⌘\`) and quick note (`⌘N`) commands through B9's
 * `libraryActionHandlers` seam. They load with the keymap after first paint (`appKeyboard.ts`). The diagnostics HUD
 * toggle (`⌥⇧⌘D`, `INK-9`) is editor-only and registers from `installEditor` (`src/app/editor/hud/hudAction.ts`);
 * `view.panHold` is engine-scoped (`src/engine/gestures`).
 */
import type { ActionContext, ActionRegistry } from '@/engine/actions';
import { t } from '@/ui/strings';
import type { LibraryActionHandlers } from '../library/actions';

export const SHORTCUTS_ACTION_ID = 'help.shortcuts';
export const FIND_ACTION_ID = 'find.open';
export const SIDEBAR_ACTION_ID = 'view.sidebarToggle';
export const QUICK_NOTE_ACTION_ID = 'notebook.new';

/** The ids `registerAppActions` owns, in registration order. */
export const APP_ACTION_IDS = Object.freeze([
  SHORTCUTS_ACTION_ID,
  FIND_ACTION_ID,
  SIDEBAR_ACTION_ID,
  QUICK_NOTE_ACTION_ID,
] as const);

/** Structural view of B9's `libraryActionHandlers` seam (`src/app/library/actions.ts`). */
export interface LibraryHandlersSource {
  get(): LibraryActionHandlers | null;
  subscribe(listener: () => void): () => void;
}

export interface AppActionDeps {
  readonly actions: ActionRegistry;
  readonly library: LibraryHandlersSource;
  /** Opens or closes the `Gestures & shortcuts` overlay. */
  readonly toggleShortcuts: () => void;
}

function libraryReady(ctx: ActionContext, library: LibraryHandlersSource): boolean {
  return ctx.screen === 'library' && library.get() !== null;
}

// region B10
/** B10's find bar action (`src/features/search/extension.ts`), registered while an editor is mounted. */
export const FIND_IN_NOTEBOOK_ACTION_ID = 'find.inNotebook';

/** B10 ruling R8: in the editor, `find.open` (the only ⌘F binding) runs `find.inNotebook` while it is enabled. */
function editorFindReady(ctx: ActionContext, actions: ActionRegistry): boolean {
  if (ctx.screen !== 'editor') return false;
  return actions.get(FIND_IN_NOTEBOOK_ACTION_ID)?.enabled(ctx) === true;
}
// endregion B10

/** Registers the four app actions; the returned function unregisters them and drops the subscription. */
export function registerAppActions(deps: AppActionDeps): () => void {
  const { actions, library } = deps;
  const changed = (): void => {
    actions.changed();
  };
  const offs: (() => void)[] = [
    actions.register({
      id: SHORTCUTS_ACTION_ID,
      title: t('shortcuts.title'),
      icon: 'keyboard',
      group: 'app',
      shortcuts: [{ key: '/', mod: true }],
      inEditable: true,
      enabled: () => true,
      run: () => {
        deps.toggleShortcuts();
      },
    }),
    actions.register({
      id: FIND_ACTION_ID,
      title: t('shortcuts.actionFind'),
      icon: 'search',
      group: 'find',
      shortcuts: [{ key: 'f', mod: true }],
      inEditable: true,
      // region B10
      enabled: (ctx) => libraryReady(ctx, library) || editorFindReady(ctx, actions),
      run: async (ctx) => {
        if (ctx.screen === 'editor') {
          await actions.invoke(FIND_IN_NOTEBOOK_ACTION_ID, ctx);
          return;
        }
        library.get()?.focusSearch();
      },
      // endregion B10
    }),
    actions.register({
      id: SIDEBAR_ACTION_ID,
      title: t('shortcuts.actionSidebar'),
      icon: 'panel-left',
      group: 'view',
      shortcuts: [{ key: '\\', mod: true }],
      inEditable: true,
      enabled: (ctx) => libraryReady(ctx, library),
      run: () => {
        library.get()?.toggleSidebar();
      },
    }),
    actions.register({
      id: QUICK_NOTE_ACTION_ID,
      title: t('library.quickNote'),
      icon: 'plus',
      group: 'notebook',
      shortcuts: [{ key: 'n', mod: true }],
      inEditable: false,
      enabled: (ctx) => libraryReady(ctx, library),
      run: () => {
        library.get()?.quickNote();
      },
    }),
    library.subscribe(changed),
  ];
  return () => {
    for (let i = offs.length - 1; i >= 0; i--) offs[i]?.();
    offs.length = 0;
  };
}
