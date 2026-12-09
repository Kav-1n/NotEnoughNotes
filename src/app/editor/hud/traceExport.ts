/**
 * Settings' Export ink trace (Q1 §4; coordinator ruling 5). It downloads the editor's rolling trace ring (the last
 * 60 s of router input taken while the diagnostics HUD showed) as `notenoughnotes-YYYYMMDD-HHMMSS.nentrace.json`
 * through `bridge.saveFile`, a standard `<a download>` blob link, so a real iPad can hand a trace to `npm run bench`
 * without Web Inspector. With nothing recorded, or no editor open, it downloads a valid 0-event trace and says
 * nothing. The ring lives in memory only (R8); this download, on the owner's tap, is its only way out.
 */
import { TRACE_FORMAT, TRACE_VERSION, type NenTrace } from '@/engine/traces/trace';
import type { PlatformBridge } from '@/platform';
import { hudEngine } from './hudEngine';

/** `notenoughnotes-YYYYMMDD-HHMMSS.nentrace.json`, in the device's local time (like `backupFileName`). */
export function traceFileName(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  const day = `${String(date.getFullYear())}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
  return `notenoughnotes-${day}-${time}.nentrace.json`;
}

/** The window fields an empty trace reads (a parameter, so tests can pass their own). */
export type TraceWindow = Pick<Window, 'innerWidth' | 'innerHeight' | 'devicePixelRatio'> & {
  readonly navigator: Pick<Navigator, 'userAgent'>;
};

/** A valid trace with no events, for when no editor is open: the window's size at zoom 1, fit to width. */
export function emptyTrace(win: TraceWindow, ms: number): NenTrace {
  return {
    format: TRACE_FORMAT,
    version: TRACE_VERSION,
    recordedAt: new Date(ms).toISOString(),
    userAgent: win.navigator.userAgent,
    viewport: {
      width: win.innerWidth,
      height: win.innerHeight,
      dpr: win.devicePixelRatio,
      zoom: 1,
      fitWidth: true,
      pageId: null,
      topPt: 0,
    },
    events: [],
  };
}

/** The mounted editor's ring as a trace (0 events while the HUD is hidden), else an empty trace. */
export function currentTrace(win: TraceWindow, ms: number): NenTrace {
  return hudEngine()?.trace.recent() ?? emptyTrace(win, ms);
}

/** Downloads `currentTrace()`; `ms` is the wall time (`services.clock.now()`) that names the file. */
export function exportTrace(
  bridge: Pick<PlatformBridge, 'saveFile'>,
  ms: number,
  win: TraceWindow = window,
): Promise<void> {
  const trace = currentTrace(win, ms);
  const blob = new Blob([JSON.stringify(trace)], { type: 'application/json' });
  return bridge.saveFile(blob, traceFileName(ms));
}
