import { describe, expect, it } from 'vitest';
import { createRecordingContext } from '@/test/recordingContext';
import type { Tool } from '../types';
import { createOverlay, type OverlayDeps } from './overlay';

function setup(tool: Partial<Tool> | null): {
  deps: OverlayDeps;
  frames: (() => void)[];
  canvas: { width: number; height: number };
  drawn: number[];
} {
  const rc = createRecordingContext();
  const canvas = { width: 0, height: 0, getContext: () => rc };
  const frames: (() => void)[] = [];
  const drawn: number[] = [];
  const deps: OverlayDeps = {
    element: {} as HTMLElement,
    canvas: canvas as unknown as HTMLCanvasElement,
    requestFrame: (cb) => frames.push(cb),
    cancelFrame: () => undefined,
    size: () => ({ w: 100, h: 50 }),
    dpr: () => 2,
    zoom: () => 1.5,
    toOverlay: (_pageId, at) => at,
    tool: () => tool as Tool | null,
  };
  return { deps, frames, canvas, drawn };
}

describe('overlay', () => {
  it('coalesces requests to one frame and draws the tool at device scale', () => {
    const zooms: number[] = [];
    const s = setup({
      renderOverlay: (o) => {
        zooms.push(o.zoom);
      },
    });
    const overlay = createOverlay(s.deps);
    overlay.request();
    overlay.request();
    expect(s.frames).toHaveLength(1);
    s.frames[0]?.();
    expect(zooms).toEqual([1.5]);
    expect(s.canvas).toMatchObject({ width: 200, height: 100 });
  });

  it('skips work when no tool draws and clears once after a tool stops drawing', () => {
    let draws = true;
    const tool: Partial<Tool> = { renderOverlay: () => undefined };
    const s = setup(tool);
    const deps: OverlayDeps = { ...s.deps, tool: () => (draws ? (tool as Tool) : null) };
    const overlay = createOverlay(deps);
    overlay.flush();
    draws = false;
    overlay.flush();
    expect(s.canvas.width).toBe(200);
    overlay.destroy();
    expect(s.canvas).toMatchObject({ width: 0, height: 0 });
    overlay.request();
    expect(s.frames).toHaveLength(0);
  });
});
