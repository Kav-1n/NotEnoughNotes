/**
 * HF6: Export ink trace in the note's own More menu. The trace ring lives in the mounted editor (R8, memory only), and
 * Settings opens only from the Library, which unmounts the editor, so Settings' button can save only an empty trace
 * there. This row saves the ring of the note that is open, while the diagnostics HUD shows: the device setting
 * `diagnostics.hud`, `?hud=1` or the e2e hook (the same condition as Settings' button). It is a persistent More row
 * (`extraItems`), so it shows at every width, the compact sheet included.
 */
import { useSyncExternalStore } from 'react';
import { t } from '@/ui/strings';
import type { MoreRowItem } from '@/ui/toolbar';
import { useDeviceSetting } from '../../keyboard/useLiveSettings';
import type { AppServices } from '../../services';
import { isHudForced, subscribeHudForced } from './hudParam';
import { exportTrace } from './traceExport';

/** The row's id: the editor handles it itself; it is not a registry action, so no command surface lists it. */
export const TRACE_EXPORT_ROW_ID = 'diagnostics.exportTrace';

/** The More row: Settings' label and icon, in the Help group after Gestures & shortcuts (the menu's last row). */
export function traceExportRow(): MoreRowItem {
  return {
    id: TRACE_EXPORT_ROW_ID,
    label: t('settings.diagnosticsExportTrace'),
    icon: 'download',
    group: 'help',
  };
}

/** Whether the diagnostics HUD shows: the `diagnostics.hud` device setting, `?hud=1` or the e2e hook (live). */
export function useHudShown(device: AppServices['device']): boolean {
  const setting = useDeviceSetting(device, 'diagnostics.hud');
  const forced = useSyncExternalStore(subscribeHudForced, isHudForced, isHudForced);
  return setting || forced;
}

/**
 * Saves the mounted editor's ring as Settings does. It runs inside the tap, so Safari takes the download as the
 * owner's own; it only reads the ring (`recent()`), which keeps recording.
 */
export function saveTraceFromEditor(services: Pick<AppServices, 'bridge' | 'clock'>): void {
  void exportTrace(services.bridge, services.clock.now()).catch((error: unknown) => {
    console.error('[editor] ink trace export failed', error);
  });
}
