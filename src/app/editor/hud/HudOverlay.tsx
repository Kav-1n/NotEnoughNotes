import { useCallback, useEffect, useSyncExternalStore, type JSX } from 'react';
import { engineRuntime } from '@/engine/core/engine';
import { useDeviceSetting } from '../../keyboard/useLiveSettings';
import { useServices } from '../../services';
import type { SlotMap } from '../../slots';
import { createLazyComponent } from '../lazyComponent';
import type { DiagnosticsHudProps } from './DiagnosticsHud';
import { watchFingerDrawTip } from './fingerDrawTip';
import { registerHudEngine } from './hudEngine';
import { isHudForced, subscribeHudForced } from './hudParam';
import { hudPredictLaunch } from './launchFlag';
import { openPageDocs } from './limits';
import { hudPredictionOverride } from './prediction';

const lazyDiagnosticsHud = createLazyComponent<DiagnosticsHudProps>(() =>
  import('./DiagnosticsHud').then((m) => m.DiagnosticsHud),
);
const LazyDiagnosticsHud = lazyDiagnosticsHud.Component;

/**
 * B12's `editor.overlay` fill (B12 items 2 and 8), mounted with every editor engine: it watches the engine for the
 * finger-draw tip and shows the diagnostics HUD while `diagnostics.hud`, `?hud=1` or the e2e hook asks for it. For Q1
 * it also hands the engine to Settings' Export ink trace (`hudEngine.ts`) and, while the HUD shows, applies the
 * prediction override: `?predict=` (with `?hud=1`), else the Stroke prediction switch (`prediction.ts`).
 */
export function HudOverlay({ engine, hand }: SlotMap['editor.overlay']): JSX.Element | null {
  const services = useServices();
  const { device } = services;
  const setting = useDeviceSetting(device, 'diagnostics.hud');
  const predictionOn = useDeviceSetting(device, 'diagnostics.prediction');
  const forced = useSyncExternalStore(subscribeHudForced, isHudForced, isHudForced);
  const oneFingerMode = useCallback(() => device.get('oneFingerMode'), [device]);
  const shown = setting || forced;
  // `?predict=` changes only with the launch flag, which drops with the session force (a re-render).
  const predictParam = hudPredictLaunch();

  useEffect(() => watchFingerDrawTip({ engine, services }), [engine, services]);

  useEffect(() => {
    const runtime = engineRuntime(engine);
    if (runtime === undefined) return;
    return registerHudEngine({
      diagnostics: runtime.diagnostics,
      trace: runtime.trace,
      pageDocs: () => openPageDocs(runtime.pages),
      tileBytes: () => runtime.tileBytes(),
    });
  }, [engine]);

  useEffect(() => {
    const diagnostics = engineRuntime(engine)?.diagnostics;
    if (diagnostics === undefined) return;
    diagnostics.setPredictionOverride(
      hudPredictionOverride({ hudShown: shown, predictParam, switchOn: predictionOn }),
    );
    return () => {
      diagnostics.setPredictionOverride(null);
    };
  }, [engine, shown, predictParam, predictionOn]);

  if (!shown) return null;
  return <LazyDiagnosticsHud engine={engine} hand={hand} oneFingerMode={oneFingerMode} />;
}
