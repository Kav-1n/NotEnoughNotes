import { useCallback, useEffect, useSyncExternalStore, type JSX } from 'react';
import { useDeviceSetting } from '../../keyboard/useLiveSettings';
import { useServices } from '../../services';
import type { SlotMap } from '../../slots';
import { DiagnosticsHud } from './DiagnosticsHud';
import { watchFingerDrawTip } from './fingerDrawTip';
import { isHudForced, subscribeHudForced } from './hudParam';

/**
 * B12's `editor.overlay` fill (B12 items 2 and 8), mounted with every editor engine: it watches the engine for the
 * finger-draw tip and shows the diagnostics HUD while `diagnostics.hud`, `?hud=1` or the e2e hook asks for it.
 */
export function HudOverlay({ engine, hand }: SlotMap['editor.overlay']): JSX.Element | null {
  const services = useServices();
  const { device } = services;
  const setting = useDeviceSetting(device, 'diagnostics.hud');
  const forced = useSyncExternalStore(subscribeHudForced, isHudForced, isHudForced);
  const oneFingerMode = useCallback(() => device.get('oneFingerMode'), [device]);

  useEffect(() => watchFingerDrawTip({ engine, services }), [engine, services]);

  if (!setting && !forced) return null;
  return <DiagnosticsHud engine={engine} hand={hand} oneFingerMode={oneFingerMode} />;
}
