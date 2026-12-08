/**
 * Engine-private gesture-prefs channel (B3-fix ruling 2; B3 item 6, S2/J2).
 *
 * NOT re-exported by `src/engine/tools/index.ts`. `createToolSettings` binds a live reader of
 * `prefs.get('gestures')` keyed by the `ToolSettingsApi` instance; pens and highlighter read
 * `snap.enabled` and `snap.delayMs` through it at each pointerdown. Unbound settings objects
 * (default engine settings, harnesses) receive `DEFAULT_GESTURES` from `@/model`.
 */
import { DEFAULT_GESTURES, type GestureSettings } from '@/model';
import type { ToolSettingsApi } from '../types';

const readers = new WeakMap<ToolSettingsApi, () => GestureSettings>();

export function bindGesturePrefs(settings: ToolSettingsApi, reader: () => GestureSettings): void {
  readers.set(settings, reader);
}

export function readGesturePrefs(settings: ToolSettingsApi): GestureSettings {
  const reader = readers.get(settings);
  return reader ? reader() : DEFAULT_GESTURES;
}
