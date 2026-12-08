/**
 * The app-level actions B12 registers in `services.actions` (B12 item 6, PRD §6.3): the `Gestures & shortcuts`
 * overlay (`⌘/`), the Library's find (`⌘F`), sidebar (`⌘\`) and quick note (`⌘N`) commands through B9's
 * `libraryActionHandlers` seam, and the diagnostics HUD toggle (`⌥⇧⌘D`, `INK-9`). `view.panHold` is engine-scoped
 * (`src/engine/gestures`).
 */
import type { ActionContext, ActionRegistry } from '@/engine/actions';
import { t } from '@/ui/strings';
import type { LibraryActionHandlers } from '../library/actions';
import type { DeviceSettingsStore } from '../services/device';

export const SHORTCUTS_ACTION_ID = 'help.shortcuts';
export const FIND_ACTION_ID = 'find.open';
export const SIDEBAR_ACTION_ID = 'view.sidebarToggle';
export const QUICK_NOTE_ACTION_ID = 'notebook.new';
export const HUD_ACTION_ID = 'view.toggleDiagnosticsHud';

/** The ids `registerAppActions` owns, in registration order. */
export const APP_ACTION_IDS = Object.freeze([
  SHORTCUTS_ACTION_ID,
  FIND_ACTION_ID,
  SIDEBAR_ACTION_ID,
  QUICK_NOTE_ACTION_ID,
  HUD_ACTION_ID,
] as const);

/** Structural view of B9's `libraryActionHandlers` seam (`src/app/library/actions.ts`). */
export interface LibraryHandlersSource {
  get(): LibraryActionHandlers | null;
  subscribe(listener: () => void): () => void;
}

export interface AppActionDeps {
  readonly actions: ActionRegistry;
  readonly library: LibraryHandlersSource;
  /** `services.device`: the HUD toggle flips `diagnostics.hud`. */
  readonly device: DeviceSettingsStore;
  /** Opens or closes the `Gestures & shortcuts` overlay. */
  readonly toggleShortcuts: () => void;
}

function libraryReady(ctx: ActionContext, library: LibraryHandlersSource): boolean {
  return ctx.screen === 'library' && library.get() !== null;
}

/** Registers the five app actions; the returned function unregisters them and drops the subscriptions. */
export function registerAppActions(deps: AppActionDeps): () => void {
  const { actions, library, device } = deps;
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
      enabled: (ctx) => libraryReady(ctx, library),
      run: () => {
        library.get()?.focusSearch();
      },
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
    actions.register({
      id: HUD_ACTION_ID,
      title: t('hud.toggleTitle'),
      icon: 'info',
      group: 'view',
      shortcuts: [{ key: 'd', mod: true, alt: true, shift: true }],
      inEditable: true,
      enabled: () => true,
      checked: () => device.get('diagnostics.hud'),
      run: async () => {
        await device.set('diagnostics.hud', !device.get('diagnostics.hud'));
      },
    }),
    library.subscribe(changed),
    device.subscribe('diagnostics.hud', changed),
  ];
  return () => {
    for (let i = offs.length - 1; i >= 0; i--) offs[i]?.();
    offs.length = 0;
  };
}
