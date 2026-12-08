import { describe, expect, it, vi } from 'vitest';
import { createRecordingContext } from '@/test/recordingContext';
import type { Tool } from '../types';
import { OVERLAY_RELEASE_IDLE_MS, createOverlay, type OverlayDeps } from './overlay';

function setup(
  tool: Partial<Tool> | null,
  extra: {
    setTimer?: (cb: () => void, ms: number) => unknown;
    clearTimer?: (id: unknown) => void;
  } = {},
): {
  deps: OverlayDeps;
  frames: (() => void)[];
  canvas: { width: number; height: number };
  widthWrites: () => number;
  rc: ReturnType<typeof createRecordingContext>;
} {
  const rc = createRecordingContext();
  let width = 0;
  let height = 0;
  let widthWriteCount = 0;
  const canvas = {
    get width() {
      return width;
    },
    set width(v: number) {
      width = v;
      widthWriteCount += 1;
    },
    get height() {
      return height;
    },
    set height(v: number) {
      height = v;
    },
    getContext: () => rc,
  };
  const frames: (() => void)[] = [];
  const deps: OverlayDeps = {
    element: {} as HTMLElement,
    canvas: canvas as unknown as HTMLCanvasElement,
    requestFrame: (cb) => frames.push(cb),
    cancelFrame: () => undefined,
    ...(extra.setTimer ? { setTimer: extra.setTimer } : {}),
    ...(extra.clearTimer ? { clearTimer: extra.clearTimer } : {}),
    size: () => ({ w: 100, h: 50 }),
    dpr: () => 2,
    zoom: () => 1.5,
    toOverlay: (_pageId, at) => at,
    tool: () => tool as Tool | null,
  };
  return { deps, frames, canvas, widthWrites: () => widthWriteCount, rc };
}

function makeFakeTimers() {
  let nextId = 1;
  let now = 0;
  const pending = new Map<number, { cb: () => void; at: number }>();
  return {
    setTimer: (cb: () => void, ms: number) => {
      const id = nextId++;
      pending.set(id, { cb, at: now + ms });
      return id;
    },
    clearTimer: (id: unknown) => {
      pending.delete(id as number);
    },
    advance(ms: number) {
      now += ms;
      for (const [id, entry] of [...pending.entries()]) {
        if (entry.at <= now) {
          pending.delete(id);
          entry.cb();
        }
      }
    },
    pendingCount: () => pending.size,
  };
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

  it('ruling 1: allocates no backing store for an inactive tool, sizes on hover, clears on end, releases after OVERLAY_RELEASE_IDLE_MS, and avoids reallocation inside the window', () => {
    const timers = makeFakeTimers();
    let active = false;
    const renderSpy = vi.fn();
    const tool: Partial<Tool> = {
      overlayActive: () => active,
      renderOverlay: renderSpy,
    };
    const s = setup(tool, { setTimer: timers.setTimer, clearTimer: timers.clearTimer });
    const overlay = createOverlay(s.deps);

    // Activating tool with no hover allocates no backing store and does not call renderOverlay
    overlay.flush();
    expect(s.canvas).toMatchObject({ width: 0, height: 0 });
    expect(s.widthWrites()).toBe(0);
    expect(renderSpy).not.toHaveBeenCalled();

    // Hover starts -> sizes canvas and draws
    active = true;
    overlay.flush();
    expect(s.canvas).toMatchObject({ width: 200, height: 100 });
    expect(s.widthWrites()).toBe(1);
    expect(renderSpy).toHaveBeenCalledTimes(1);

    // Hover ends -> clears once, keeps canvas size during idle window
    const clearsBefore = s.rc.calls('clearRect').length;
    active = false;
    overlay.flush();
    expect(s.rc.calls('clearRect').length).toBe(clearsBefore + 1);
    expect(s.canvas).toMatchObject({ width: 200, height: 100 });

    // Second hover inside the idle window does NOT reallocate (widthWrites stays 1)
    timers.advance(OVERLAY_RELEASE_IDLE_MS - 100);
    expect(s.canvas.width).toBe(200);
    active = true;
    overlay.flush();
    expect(s.widthWrites()).toBe(1);
    expect(renderSpy).toHaveBeenCalledTimes(2);
    expect(timers.pendingCount()).toBe(0);

    // Hover ends again -> not released at OVERLAY_RELEASE_IDLE_MS - 1, released at OVERLAY_RELEASE_IDLE_MS
    active = false;
    overlay.flush();
    timers.advance(OVERLAY_RELEASE_IDLE_MS - 1);
    expect(s.canvas.width).toBe(200);
    timers.advance(1);
    expect(s.canvas).toMatchObject({ width: 0, height: 0 });
  });

  it('ruling 1: destroy() cancels a pending idle release timer', () => {
    const timers = makeFakeTimers();
    let active = true;
    const tool: Partial<Tool> = {
      overlayActive: () => active,
      renderOverlay: () => undefined,
    };
    const s = setup(tool, { setTimer: timers.setTimer, clearTimer: timers.clearTimer });
    const overlay = createOverlay(s.deps);
    overlay.flush();
    active = false;
    overlay.flush();
    expect(timers.pendingCount()).toBe(1);
    overlay.destroy();
    expect(timers.pendingCount()).toBe(0);
    expect(s.canvas).toMatchObject({ width: 0, height: 0 });
  });
});
