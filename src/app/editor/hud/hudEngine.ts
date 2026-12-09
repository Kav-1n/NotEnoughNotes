/**
 * The editor engine the HUD overlay is mounted with (Q1 §4). Settings opens over a mounted editor, so its Export ink
 * trace reaches the engine's rolling trace ring through this, and so do the e2e-only HUD hooks (diagnostics, tile
 * pool and page window). One editor shows at a time: a newer registration replaces an older one, whose cleanup then
 * leaves the newer one in place. Nothing here holds data of its own, and it imports types only, so Settings can use
 * it without loading the engine.
 */
import type { Diagnostics } from '@/engine/diagnostics/diagnostics';
import type { TraceRecorder } from '@/engine/traces/trace';

export interface HudEngineSource {
  readonly diagnostics: Diagnostics;
  readonly trace: TraceRecorder;
  /** Page documents the engine holds open now (its visible ± `OPEN_PAGES` window, plus holds). */
  pageDocs(): number;
  /** Tile pool bytes now (`POOL_CAP_BYTES` cap). */
  tileBytes(): number;
}

let current: HudEngineSource | null = null;

export function registerHudEngine(source: HudEngineSource): () => void {
  current = source;
  return () => {
    if (current === source) current = null;
  };
}

/** The mounted editor's engine, `null` without one (the Library, or Settings opened from it). */
export function hudEngine(): HudEngineSource | null {
  return current;
}
