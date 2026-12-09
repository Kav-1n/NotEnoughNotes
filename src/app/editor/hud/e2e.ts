import type { DiagnosticsSnapshot } from '@/engine/diagnostics/diagnostics';
import type { NenTrace } from '@/engine/traces/trace';
import { hudEngine } from './hudEngine';
import { setHudForcedByHook } from './hudParam';

/** Q1: the mounted editor's diagnostics snapshot, with the figures the HUD shows next to it. */
interface NenHudDiagnostics extends DiagnosticsSnapshot {
  /** Page documents the engine holds open (the HUD's open page docs). */
  readonly pageDocs: number;
  /** Tile pool bytes, read now (the snapshot's `tileMB` is as of its last publish). */
  readonly tileBytes: number;
  /** Events the rolling trace ring holds. */
  readonly ringSize: number;
}

/**
 * E2E-only `window.__nen.hud` (B12 item 8, J13): shows the HUD without writing `diagnostics.hud`. Q1 adds the mounted
 * editor's diagnostics and trace ring (`npm run bench`'s `@perf` spec), through `hudEngine.ts`.
 */
interface NenHudHooks {
  /** `true` forces the HUD on for this session; `false` drops that force (the device setting still applies). */
  setVisible(on: boolean): void;
  /** Whether a HUD panel is on screen. */
  visible(): boolean;
  /** Q1: the mounted editor's diagnostics, open page docs, tile bytes and ring size; `null` without an editor. */
  diagnostics(): NenHudDiagnostics | null;
  /**
   * Q1: records diagnostics while the HUD is hidden (move-time and layout-read runs without the panel's own work);
   * turning them off drops the trace ring too. `false` without an editor.
   */
  setDiagnostics(on: boolean): boolean;
  /** Q1: zeroes the counters (`diagnostics.reset()`); `false` without an editor. */
  resetDiagnostics(): boolean;
  /** Q1: the rolling trace ring as a trace (`recent()`, what Export ink trace saves); `null` without an editor. */
  trace(): NenTrace | null;
  /** Q1: turns the trace ring on (the default) or off, for the ring-on/off A/B; `false` without an editor. */
  setTraceRing(on: boolean): boolean;
}

declare global {
  interface NenTestHooks {
    hud?: NenHudHooks;
  }
}

export function installHudHooks(): () => void {
  const target = window.__nen;
  const hooks: NenHudHooks = {
    setVisible(on) {
      setHudForcedByHook(on);
    },
    visible: () => document.querySelector('[data-testid="diagnostics-hud"]') !== null,
    diagnostics() {
      const source = hudEngine();
      if (source === null) return null;
      return {
        ...source.diagnostics.snapshot(),
        pageDocs: source.pageDocs(),
        tileBytes: source.tileBytes(),
        ringSize: source.trace.ringSize,
      };
    },
    setDiagnostics(on) {
      const source = hudEngine();
      if (source === null) return false;
      source.diagnostics.setEnabled(on);
      if (!on) source.trace.clearRing();
      return true;
    },
    resetDiagnostics() {
      const source = hudEngine();
      if (source === null) return false;
      source.diagnostics.reset();
      return true;
    },
    trace: () => hudEngine()?.trace.recent() ?? null,
    setTraceRing(on) {
      const source = hudEngine();
      if (source === null) return false;
      source.trace.setRing(on);
      return true;
    },
  };
  if (target) target.hud = hooks;
  return () => {
    setHudForcedByHook(false);
    if (target?.hud === hooks) delete target.hud;
  };
}
