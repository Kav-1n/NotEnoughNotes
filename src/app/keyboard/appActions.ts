/**
 * The app-level actions B12 registers in `services.actions` (B12 item 6, PRD §6.3): the `Gestures & shortcuts`
 * overlay (`⌘/`), the Library's find (`⌘F`), sidebar (`⌘\`) and quick note (`⌘N`) commands through B9's
 * `libraryActionHandlers` seam, and the diagnostics HUD toggle (`⌥⇧⌘D`, `INK-9`). `view.panHold` is engine-scoped
 * (`src/engine/gestures`).
 */
import type { ActionContext, ActionRegistry } from '@/engine/actions';
import { t } from '@/ui/strings';
import { clearHudForced, isHudForced, subscribeHudForced } from '../editor/hud/hudParam';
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
  /** `services.device`: the HUD toggle writes `diagnostics.hud`. */
  readonly device: DeviceSettingsStore;
  /** Opens or closes the `Gestures & shortcuts` overlay. */
  readonly toggleShortcuts: () => void;
}

function libraryReady(ctx: ActionContext, library: LibraryHandlersSource): boolean {
  return ctx.screen === 'library' && library.get() !== null;
}

/** Whether the diagnostics HUD shows: the device setting, `?hud=1` or the e2e hook (J13). */
export function hudVisible(device: Pick<DeviceSettingsStore, 'get'>): boolean {
  return device.get('diagnostics.hud') || isHudForced();
}

/**
 * `⌥⇧⌘D` toggles what the user sees: a visible HUD hides (dropping a `?hud=1` force for the session, which never
 * writes the setting), a hidden one shows and stays on through `diagnostics.hud`.
 */
export async function toggleHud(device: DeviceSettingsStore): Promise<void> {
  if (!hudVisible(device)) {
    await device.set('diagnostics.hud', true);
    return;
  }
  clearHudForced();
  if (device.get('diagnostics.hud')) await device.set('diagnostics.hud', false);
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
      checked: () => hudVisible(device),
      run: () => toggleHud(device),
    }),
    library.subscribe(changed),
    device.subscribe('diagnostics.hud', changed),
    subscribeHudForced(changed),
  ];
  return () => {
    for (let i = offs.length - 1; i >= 0; i--) offs[i]?.();
    offs.length = 0;
  };
}
