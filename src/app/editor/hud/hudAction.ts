/**
 * The diagnostics HUD toggle `view.toggleDiagnosticsHud` (`⌥⇧⌘D`, B12 item 8, `INK-9`). It is editor-only, so
 * `installEditor` registers it with every engine mount (ARCHITECTURE §6 step 4) and it ships in the editor chunk.
 */
import type { ActionRegistry } from '@/engine/actions';
import { t } from '@/ui/strings';
import type { DeviceSettingsStore } from '../../services/device';
import { clearHudForced, isHudForced, subscribeHudForced } from './hudParam';

export const HUD_ACTION_ID = 'view.toggleDiagnosticsHud';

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

/** Registers the toggle; the returned function unregisters it and drops its subscriptions. */
export function registerHudAction(
  actions: ActionRegistry,
  device: DeviceSettingsStore,
): () => void {
  const changed = (): void => {
    actions.changed();
  };
  const offs = [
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
    device.subscribe('diagnostics.hud', changed),
    subscribeHudForced(changed),
  ];
  return () => {
    for (let i = offs.length - 1; i >= 0; i--) offs[i]?.();
    offs.length = 0;
  };
}
