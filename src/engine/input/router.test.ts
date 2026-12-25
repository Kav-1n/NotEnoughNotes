// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageAt, PointerClaim, PointerInterceptor, Tool, ToolPointer } from '../types';
import { CANVAS_CONTROL_ATTRIBUTE, CONTROL_CLICK_WINDOW_MS } from './canvasControls';
import { resolveInputConfig } from './config';
import type {
  GestureConfig,
  GestureRecognizer,
  PalmContactEvent,
  PalmHooks,
  PalmShield,
  PalmVerdict,
} from './gesture';
import { minimalPanPinch } from './minimalPanPinch';
import { createRouter, type RawPointerEvent, type Router, type RouterHost } from './router';

// ---------------------------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------------------------

interface PointerInit {
  pointerId?: number;
  pointerType?: 'pen' | 'touch' | 'mouse';
  clientX?: number;
  clientY?: number;
  timeStamp?: number;
  button?: number;
  buttons?: number;
  pressure?: number;
  coalesced?: { x: number; y: number; t: number }[];
  predicted?: { x: number; y: number; t: number }[];
  target?: Element;
  width?: number;
  height?: number;
}

function sub(x: number, y: number, t: number): object {
  return {
    clientX: x,
    clientY: y,
    timeStamp: t,
    pressure: 0.5,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    buttons: 1,
  };
}

function firePointer(el: Element, type: string, init: PointerInit = {}): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const props: Record<string, unknown> = {
    pointerId: init.pointerId ?? 1,
    pointerType: init.pointerType ?? 'pen',
    clientX: init.clientX ?? 100,
    clientY: init.clientY ?? 100,
    button: init.button ?? 0,
    buttons: init.buttons ?? (type === 'pointerup' ? 0 : 1),
    pressure: init.pressure ?? 0.5,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    width: init.width ?? 1,
    height: init.height ?? 1,
    shiftKey: false,
    altKey: false,
    timeStamp: init.timeStamp ?? 0,
  };
  if (init.coalesced !== undefined) {
    const list = init.coalesced.map((c) => sub(c.x, c.y, c.t));
    props.getCoalescedEvents = () => list;
  }
  if (init.predicted !== undefined) {
    const list = init.predicted.map((c) => sub(c.x, c.y, c.t));
    props.getPredictedEvents = () => list;
  }
  for (const [k, v] of Object.entries(props)) {
    Object.defineProperty(e, k, { value: v, configurable: true });
  }
  (init.target ?? el).dispatchEvent(e);
  return e;
}

function fireSimple(el: Element, type: string, extra: Record<string, unknown> = {}): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  for (const [k, v] of Object.entries(extra)) Object.defineProperty(e, k, { value: v });
  el.dispatchEvent(e);
  return e;
}

interface ToolSpy {
  readonly tool: Tool;
  readonly down: ReturnType<typeof vi.fn<(p: ToolPointer) => void>>;
  readonly move: ReturnType<typeof vi.fn<(p: ToolPointer) => void>>;
  readonly up: ReturnType<typeof vi.fn<(p: ToolPointer) => void>>;
  readonly cancel: ReturnType<typeof vi.fn<(p: ToolPointer, reason: string) => void>>;
  readonly hover: ReturnType<typeof vi.fn<(p: ToolPointer | null) => void>>;
}

function toolSpy(): ToolSpy {
  const down = vi.fn<(p: ToolPointer) => void>();
  const move = vi.fn<(p: ToolPointer) => void>();
  const up = vi.fn<(p: ToolPointer) => void>();
  const cancel = vi.fn<(p: ToolPointer, reason: string) => void>();
  const hover = vi.fn<(p: ToolPointer | null) => void>();
  const tool: Tool = {
    onPointerDown: down,
    onPointerMove: move,
    onPointerUp: up,
    onPointerCancel: cancel,
    onHover: hover,
    cursor: () => ({ css: 'crosshair' }),
    deactivate: () => undefined,
  };
  return { tool, down, move, up, cancel, hover };
}

function claimSpy(): {
  claim: PointerClaim;
  move: ReturnType<typeof vi.fn<(p: ToolPointer) => void>>;
  up: ReturnType<typeof vi.fn<(p: ToolPointer) => void>>;
  cancel: ReturnType<typeof vi.fn<(p: ToolPointer, reason: string) => void>>;
} {
  const move = vi.fn<(p: ToolPointer) => void>();
  const up = vi.fn<(p: ToolPointer) => void>();
  const cancel = vi.fn<(p: ToolPointer, reason: string) => void>();
  return {
    claim: { onPointerMove: move, onPointerUp: up, onPointerCancel: cancel },
    move,
    up,
    cancel,
  };
}

interface FakeShield {
  shield: PalmShield;
  hooks: () => PalmHooks;
  seen: PalmContactEvent[];
}

function fakeShield(verdicts: (e: PalmContactEvent) => PalmVerdict): FakeShield {
  let hooks: PalmHooks | null = null;
  const seen: PalmContactEvent[] = [];
  return {
    shield: {
      see: (e) => {
        seen.push(e);
        return verdicts(e);
      },
      connect: (h) => {
        hooks = h;
        return () => {
          hooks = null;
        };
      },
    },
    hooks: () => {
      if (hooks === null) throw new Error('not connected');
      return hooks;
    },
    seen,
  };
}

interface Rig {
  viewport: HTMLElement;
  router: Router;
  host: RouterHost;
  spy: ToolSpy;
  begin: ReturnType<typeof vi.fn<() => () => void>>;
  released: number[];
  cam: {
    begin: ReturnType<typeof vi.fn<(t: number) => void>>;
    dragBy: ReturnType<typeof vi.fn<(dx: number, dy: number) => void>>;
    zoomAt: ReturnType<typeof vi.fn<(f: number, x: number, y: number) => void>>;
    release: ReturnType<typeof vi.fn<(vx: number, vy: number) => void>>;
    scrollBy: ReturnType<typeof vi.fn<(dx: number, dy: number) => void>>;
    rollback: ReturnType<typeof vi.fn<(t: number) => void>>;
    hold: ReturnType<typeof vi.fn<() => void>>;
    unhold: ReturnType<typeof vi.fn<() => void>>;
  };
  penActive: boolean[];
  markPenSeen: ReturnType<typeof vi.fn<() => void>>;
  setVisibility(state: 'visible' | 'hidden'): void;
  setInterceptor(fn: PointerInterceptor | null): void;
  timers: { at: number; cb: () => void }[];
  advance(ms: number): void;
  setNow(t: number): void;
}

function makeRig(
  opts: {
    palm?: PalmShield | null;
    caps?: { coalescedEvents?: boolean; predictedEvents?: boolean };
    config?: GestureConfig;
    recognizer?: GestureRecognizer;
  } = {},
): Rig {
  const viewport = document.createElement('div');
  viewport.className = 'viewport';
  document.body.append(viewport);
  const spy = toolSpy();
  const released: number[] = [];
  let tokenSeq = 0;
  const begin = vi.fn(() => {
    const id = ++tokenSeq;
    return () => {
      released.push(id);
    };
  });
  const cam = {
    begin: vi.fn<(t: number) => void>(),
    dragBy: vi.fn<(dx: number, dy: number) => void>(),
    zoomAt: vi.fn<(f: number, x: number, y: number) => void>(),
    release: vi.fn<(vx: number, vy: number) => void>(),
    scrollBy: vi.fn<(dx: number, dy: number) => void>(),
    rollback: vi.fn<(t: number) => void>(),
    hold: vi.fn<() => void>(),
    unhold: vi.fn<() => void>(),
  };
  const penActive: boolean[] = [];
  const markPenSeen = vi.fn<() => void>();
  let interceptor: PointerInterceptor | null = null;
  let visibility: ((s: 'visible' | 'hidden') => void) | null = null;
  const timers: { at: number; cb: () => void }[] = [];
  let now = 0;
  const config = opts.config ?? resolveInputConfig();
  const host: RouterHost = {
    tool: () => spy.tool,
    interceptor: () => interceptor,
    // One page at client y ≥ 0; page pt = client px / 2 (zoom 2).
    ownerAt: (x, y): PageAt | null => (y < 0 ? null : { pageId: 'p1', at: { x: x / 2, y: y / 2 } }),
    toPage: (_id, x, y) => ({ x: x / 2, y: y / 2 }),
    config: () => config,
    caps: {
      coalescedEvents: opts.caps?.coalescedEvents ?? true,
      predictedEvents: opts.caps?.predictedEvents ?? true,
      twistSeen: false,
    },
    markPenSeen,
    setPenActive: (a) => penActive.push(a),
    beginContact: begin,
    camera: cam,
    invoke: () => undefined,
    screen: () => ({ width: 1000, height: 800 }),
    isCanvasTarget: () => true,
    now: () => now,
  };
  const router = createRouter({
    viewport,
    window,
    onVisibility: (cb) => {
      visibility = cb;
      return () => {
        visibility = null;
      };
    },
    clock: {
      now: () => now,
      setTimer: (ms, cb) => {
        const entry = { at: now + ms, cb };
        timers.push(entry);
        return () => {
          const i = timers.indexOf(entry);
          if (i >= 0) timers.splice(i, 1);
        };
      },
    },
    host,
    recognizer: opts.recognizer ?? minimalPanPinch,
    palm: opts.palm ?? null,
  });
  return {
    viewport,
    router,
    host,
    spy,
    begin,
    released,
    cam,
    penActive,
    markPenSeen,
    setVisibility: (s) => visibility?.(s),
    setInterceptor: (fn) => {
      interceptor = fn;
    },
    timers,
    advance(ms) {
      now += ms;
      for (const t of [...timers]) {
        if (t.at <= now) {
          timers.splice(timers.indexOf(t), 1);
          t.cb();
        }
      }
    },
    setNow(t) {
      now = t;
    },
  };
}

let rig: Rig;
afterEach(() => {
  rig.router.destroy();
  rig.viewport.remove();
  document.body.replaceChildren();
});

/** A pen stroke from t=0 to t=`duration` starting at (`x`, `y`). */
function penStroke(r: Rig, duration: number, x = 100, y = 100, id = 1): void {
  firePointer(r.viewport, 'pointerdown', { pointerId: id, clientX: x, clientY: y, timeStamp: 0 });
  firePointer(r.viewport, 'pointermove', {
    pointerId: id,
    clientX: x + 10,
    clientY: y + 10,
    timeStamp: duration,
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------------------------------------------

describe('router: pen path', () => {
  beforeEach(() => {
    rig = makeRig();
  });

  it('routes pen down/move/up to the tool in page pt with coalesced samples', () => {
    firePointer(rig.viewport, 'pointerdown', { clientX: 100, clientY: 200, timeStamp: 1 });
    firePointer(rig.viewport, 'pointermove', {
      clientX: 120,
      clientY: 220,
      timeStamp: 9,
      coalesced: [
        { x: 110, y: 210, t: 5 },
        { x: 120, y: 220, t: 9 },
      ],
    });
    firePointer(rig.viewport, 'pointerup', { clientX: 120, clientY: 220, timeStamp: 12 });
    expect(rig.spy.down).toHaveBeenCalledTimes(1);
    const down = rig.spy.down.mock.calls[0]?.[0];
    expect(down?.pageId).toBe('p1');
    expect(down?.at).toEqual({ x: 50, y: 100 });
    const move = rig.spy.move.mock.calls[0]?.[0];
    expect(move?.samples.map((s) => [s.x, s.y, s.t])).toEqual([
      [55, 105, 5],
      [60, 110, 9],
    ]);
    expect(move?.samples[0]?.pressure).toBe(0.5);
    expect(rig.spy.up).toHaveBeenCalledTimes(1);
    expect(rig.spy.cancel).not.toHaveBeenCalled();
    expect(rig.markPenSeen).toHaveBeenCalledTimes(1);
  });

  it('falls back to [event] without coalesced events', () => {
    firePointer(rig.viewport, 'pointerdown', { timeStamp: 0 });
    firePointer(rig.viewport, 'pointermove', { clientX: 140, clientY: 160, timeStamp: 8 });
    const move = rig.spy.move.mock.calls[0]?.[0];
    expect(move?.samples).toHaveLength(1);
    expect(move?.samples[0]).toMatchObject({ x: 70, y: 80, t: 8 });
  });

  it('caps predicted samples at 2 and 16 ms and never sends them without the capability', () => {
    firePointer(rig.viewport, 'pointerdown', { timeStamp: 0 });
    firePointer(rig.viewport, 'pointermove', {
      timeStamp: 10,
      predicted: [
        { x: 1, y: 1, t: 14 },
        { x: 2, y: 2, t: 18 },
        { x: 3, y: 3, t: 22 },
      ],
    });
    firePointer(rig.viewport, 'pointermove', {
      timeStamp: 20,
      predicted: [{ x: 1, y: 1, t: 40 }],
    });
    expect(rig.spy.move.mock.calls[0]?.[0].predicted).toHaveLength(2);
    expect(rig.spy.move.mock.calls[1]?.[0].predicted).toHaveLength(0);
    rig.router.destroy();
    rig.viewport.remove();
    rig = makeRig({ caps: { predictedEvents: false } });
    firePointer(rig.viewport, 'pointerdown', { timeStamp: 0 });
    firePointer(rig.viewport, 'pointermove', { timeStamp: 10, predicted: [{ x: 1, y: 1, t: 12 }] });
    expect(rig.spy.move.mock.calls[0]?.[0].predicted).toHaveLength(0);
  });

  it('sets data-pen-active while the pen is down plus penLockoutMs', () => {
    firePointer(rig.viewport, 'pointerdown', { timeStamp: 0 });
    expect(rig.penActive.at(-1)).toBe(true);
    firePointer(rig.viewport, 'pointerup', { timeStamp: 50 });
    expect(rig.penActive.at(-1)).toBe(true);
    rig.advance(299);
    expect(rig.penActive.at(-1)).toBe(true);
    rig.advance(2);
    expect(rig.penActive.at(-1)).toBe(false);
  });

  it('ignores touches while the pen is down and within penLockoutMs after it lifts', () => {
    firePointer(rig.viewport, 'pointerdown', { pointerId: 1, timeStamp: 0 });
    firePointer(rig.viewport, 'pointerdown', { pointerId: 2, pointerType: 'touch', timeStamp: 10 });
    firePointer(rig.viewport, 'pointerdown', { pointerId: 3, pointerType: 'touch', timeStamp: 11 });
    firePointer(rig.viewport, 'pointermove', {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 200,
      timeStamp: 20,
    });
    expect(rig.cam.begin).not.toHaveBeenCalled();
    firePointer(rig.viewport, 'pointerup', { pointerId: 2, pointerType: 'touch', timeStamp: 21 });
    firePointer(rig.viewport, 'pointerup', { pointerId: 3, pointerType: 'touch', timeStamp: 22 });
    firePointer(rig.viewport, 'pointerup', { pointerId: 1, timeStamp: 100 });
    // 200 ms after lift: still locked out.
    firePointer(rig.viewport, 'pointerdown', {
      pointerId: 4,
      pointerType: 'touch',
      timeStamp: 300,
    });
    firePointer(rig.viewport, 'pointerdown', {
      pointerId: 5,
      pointerType: 'touch',
      timeStamp: 301,
    });
    firePointer(rig.viewport, 'pointermove', {
      pointerId: 4,
      pointerType: 'touch',
      clientX: 300,
      timeStamp: 310,
    });
    expect(rig.cam.begin).not.toHaveBeenCalled();
  });
});

describe('router: E4 contact tokens', () => {
  beforeEach(() => {
    rig = makeRig();
  });

  function expectOneReleased(): void {
    expect(rig.begin).toHaveBeenCalledTimes(1);
    expect(rig.released).toEqual([1]);
    expect(rig.router.liveTokens).toBe(0);
  }

  it('E4: releases contact on pointerup', () => {
    penStroke(rig, 200);
    firePointer(rig.viewport, 'pointerup', { timeStamp: 210 });
    rig.router.destroy();
    expectOneReleased();
  });

  it('E4: releases contact on pointercancel', () => {
    penStroke(rig, 200);
    firePointer(rig.viewport, 'pointercancel', { timeStamp: 210 });
    firePointer(rig.viewport, 'pointerup', { timeStamp: 220 });
    rig.router.destroy();
    expectOneReleased();
  });

  it('E4: releases contact on lostpointercapture', () => {
    let captured = false;
    rig.viewport.setPointerCapture = () => {
      captured = true;
    };
    rig.viewport.hasPointerCapture = () => captured;
    rig.viewport.releasePointerCapture = () => {
      captured = false;
    };
    penStroke(rig, 200);
    expect(captured).toBe(true);
    firePointer(rig.viewport, 'lostpointercapture', { timeStamp: 210 });
    firePointer(rig.viewport, 'pointerup', { timeStamp: 220 });
    rig.router.destroy();
    expectOneReleased();
  });

  it('E4: releases contact on blur', () => {
    penStroke(rig, 200);
    window.dispatchEvent(new Event('blur'));
    rig.router.destroy();
    expectOneReleased();
  });

  it('E4: releases contact on hidden', () => {
    penStroke(rig, 200);
    rig.setVisibility('hidden');
    rig.router.destroy();
    expectOneReleased();
  });

  it('E4: releases contact on reclassifyAsPalm', () => {
    penStroke(rig, 200);
    rig.router.reclassifyAsPalm(1);
    rig.router.reclassifyAsPalm(1);
    firePointer(rig.viewport, 'pointerup', { timeStamp: 220 });
    rig.router.destroy();
    expectOneReleased();
    expect(rig.spy.cancel).toHaveBeenCalledTimes(1);
    expect(rig.spy.cancel.mock.calls[0]?.[1]).toBe('palm');
    expect(rig.spy.up).not.toHaveBeenCalled();
  });

  it('E4: releases contact on destroy mid-stroke', () => {
    penStroke(rig, 200);
    expect(rig.router.liveTokens).toBe(1);
    rig.router.destroy();
    rig.router.destroy();
    expectOneReleased();
    // A long stroke commits on destroy (never lose visible ink).
    expect(rig.spy.up).toHaveBeenCalledTimes(1);
    // Listeners are gone: further events do nothing.
    firePointer(rig.viewport, 'pointerdown', { pointerId: 9, timeStamp: 500 });
    expect(rig.spy.down).toHaveBeenCalledTimes(1);
  });
});

describe('router: E2 lifecycle exits and cancel rules', () => {
  beforeEach(() => {
    rig = makeRig();
  });

  it('E2: blur, hidden and lost capture end strokes as cancel', () => {
    // Short strokes are discarded with reason `lifecycle`.
    rig.setNow(40);
    penStroke(rig, 30, 100, 100, 1);
    window.dispatchEvent(new Event('blur'));
    expect(rig.spy.cancel.mock.calls.at(-1)?.[1]).toBe('lifecycle');

    penStroke(rig, 30, 100, 100, 2);
    rig.setVisibility('hidden');
    expect(rig.spy.cancel).toHaveBeenCalledTimes(2);
    expect(rig.spy.cancel.mock.calls.at(-1)?.[1]).toBe('lifecycle');

    let captured = false;
    rig.viewport.setPointerCapture = () => {
      captured = true;
    };
    rig.viewport.hasPointerCapture = () => captured;
    rig.viewport.releasePointerCapture = () => {
      captured = false;
    };
    penStroke(rig, 30, 100, 100, 3);
    firePointer(rig.viewport, 'lostpointercapture', { pointerId: 3, timeStamp: 40 });
    expect(rig.spy.cancel).toHaveBeenCalledTimes(3);
    expect(rig.spy.up).not.toHaveBeenCalled();

    // A longer stroke commits its visible ink on a lifecycle exit.
    rig.setNow(500);
    penStroke(rig, 300, 100, 100, 4);
    window.dispatchEvent(new Event('blur'));
    expect(rig.spy.up).toHaveBeenCalledTimes(1);
    expect(rig.router.liveTokens).toBe(0);
  });

  it('pointercancel discards a stroke shorter than cancelShortMs', () => {
    penStroke(rig, 30);
    firePointer(rig.viewport, 'pointercancel', { timeStamp: 60 });
    expect(rig.spy.cancel.mock.calls[0]?.[1]).toBe('system');
    expect(rig.spy.up).not.toHaveBeenCalled();
  });

  it('pointercancel discards a stroke that started in a bottom corner', () => {
    penStroke(rig, 400, 20, 790);
    firePointer(rig.viewport, 'pointercancel', { timeStamp: 500 });
    expect(rig.spy.cancel).toHaveBeenCalledTimes(1);
    penStroke(rig, 400, 985, 780, 2);
    firePointer(rig.viewport, 'pointercancel', { pointerId: 2, timeStamp: 500 });
    expect(rig.spy.cancel).toHaveBeenCalledTimes(2);
    expect(rig.spy.up).not.toHaveBeenCalled();
  });

  it('pointercancel commits any other stroke', () => {
    penStroke(rig, 400, 500, 790);
    firePointer(rig.viewport, 'pointercancel', { timeStamp: 500 });
    expect(rig.spy.cancel).not.toHaveBeenCalled();
    expect(rig.spy.up).toHaveBeenCalledTimes(1);
  });
});

describe('router: interceptor and palm shield', () => {
  it('asks the interceptor before the tool for pen and mouse downs; a claim never reaches the tool', () => {
    rig = makeRig();
    const order: string[] = [];
    const c = claimSpy();
    rig.setInterceptor((p) => {
      order.push(`intercept:${p.pointerType}`);
      return p.pointerType === 'pen' ? c.claim : null;
    });
    rig.spy.down.mockImplementation(() => order.push('tool'));
    penStroke(rig, 200);
    firePointer(rig.viewport, 'pointerup', { timeStamp: 210 });
    firePointer(rig.viewport, 'pointerdown', {
      pointerId: 7,
      pointerType: 'mouse',
      timeStamp: 300,
    });
    firePointer(rig.viewport, 'pointerup', { pointerId: 7, pointerType: 'mouse', timeStamp: 320 });
    expect(order).toEqual(['intercept:pen', 'intercept:mouse', 'tool']);
    expect(c.move).toHaveBeenCalledTimes(1);
    expect(c.up).toHaveBeenCalledTimes(1);
    expect(rig.spy.move).not.toHaveBeenCalled();
  });

  it('reclassifyAsPalm cancels a claim with reason palm once and releases its token', () => {
    rig = makeRig();
    const c = claimSpy();
    rig.setInterceptor(() => c.claim);
    penStroke(rig, 200);
    expect(rig.router.liveTokens).toBe(1);
    rig.router.reclassifyAsPalm(1);
    rig.router.reclassifyAsPalm(1);
    firePointer(rig.viewport, 'pointermove', { timeStamp: 230 });
    firePointer(rig.viewport, 'pointerup', { timeStamp: 240 });
    expect(c.cancel).toHaveBeenCalledTimes(1);
    expect(c.cancel.mock.calls[0]?.[1]).toBe('palm');
    expect(c.move).toHaveBeenCalledTimes(1);
    expect(c.up).not.toHaveBeenCalled();
    expect(rig.router.liveTokens).toBe(0);
  });

  it('a held 1-finger touch reaches the interceptor only after release, replayed in timestamp order', () => {
    const palm = fakeShield((e) =>
      e.pointerType === 'touch' && e.kind === 'down' ? 'hold' : 'pass',
    );
    rig = makeRig({ palm: palm.shield });
    const c = claimSpy();
    const asked = vi.fn((_p: ToolPointer) => c.claim);
    rig.setInterceptor(asked);
    const touch = { pointerId: 5, pointerType: 'touch' as const };
    firePointer(rig.viewport, 'pointerdown', { ...touch, clientX: 100, timeStamp: 0 });
    firePointer(rig.viewport, 'pointermove', { ...touch, clientX: 110, timeStamp: 10 });
    firePointer(rig.viewport, 'pointermove', { ...touch, clientX: 120, timeStamp: 20 });
    expect(asked).not.toHaveBeenCalled();
    expect(palm.seen.map((e) => e.kind)).toEqual(['down', 'move', 'move']);
    palm.hooks().release(5);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(c.move.mock.calls.map((call) => call[0].client.x)).toEqual([110, 120]);
    firePointer(rig.viewport, 'pointermove', { ...touch, clientX: 130, timeStamp: 30 });
    expect(c.move).toHaveBeenCalledTimes(3);
    expect(rig.spy.down).not.toHaveBeenCalled();
  });

  it('a rejected touch reaches nothing; rollbackCamera reaches the camera', () => {
    const palm = fakeShield((e) =>
      e.pointerType === 'touch' && e.kind === 'down' ? 'hold' : 'pass',
    );
    rig = makeRig({ palm: palm.shield });
    const c = claimSpy();
    const asked = vi.fn((_p: ToolPointer) => c.claim);
    rig.setInterceptor(asked);
    firePointer(rig.viewport, 'pointerdown', { pointerId: 5, pointerType: 'touch', timeStamp: 0 });
    palm.hooks().reject(5);
    firePointer(rig.viewport, 'pointermove', { pointerId: 5, pointerType: 'touch', timeStamp: 10 });
    firePointer(rig.viewport, 'pointerup', { pointerId: 5, pointerType: 'touch', timeStamp: 20 });
    expect(asked).not.toHaveBeenCalled();
    palm.hooks().rollbackCamera(123);
    expect(rig.cam.rollback).toHaveBeenCalledWith(123);
  });

  it('a rejected pen down never reaches the tool', () => {
    const palm = fakeShield((e) => (e.kind === 'down' ? 'reject' : 'pass'));
    rig = makeRig({ palm: palm.shield });
    penStroke(rig, 200);
    expect(rig.spy.down).not.toHaveBeenCalled();
    expect(rig.router.liveTokens).toBe(0);
  });
});

describe('router: editable rule (T4)', () => {
  let editable: HTMLElement;
  let outside: HTMLElement;
  beforeEach(() => {
    rig = makeRig();
    const world = document.createElement('div');
    const layer = document.createElement('div');
    layer.className = 'text-layer';
    editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    editable.tabIndex = 0;
    layer.append(editable);
    outside = document.createElement('div');
    world.append(layer, outside);
    rig.viewport.append(world);
    editable.focus();
  });

  it('never routes or prevents pen, mouse and single-touch downs inside the focused editable', () => {
    for (const pointerType of ['pen', 'mouse', 'touch'] as const) {
      const e = firePointer(rig.viewport, 'pointerdown', {
        pointerId: 3,
        pointerType,
        target: editable,
        timeStamp: 0,
      });
      firePointer(rig.viewport, 'pointermove', {
        pointerId: 3,
        pointerType,
        target: editable,
        timeStamp: 5,
      });
      firePointer(rig.viewport, 'pointerup', {
        pointerId: 3,
        pointerType,
        target: editable,
        timeStamp: 9,
      });
      expect(e.defaultPrevented).toBe(false);
    }
    expect(rig.spy.down).not.toHaveBeenCalled();
    expect(rig.begin).not.toHaveBeenCalled();
    for (const type of ['touchstart', 'selectstart', 'contextmenu', 'dragstart']) {
      const e = fireSimple(editable, type, { touches: { length: 1 } });
      expect(e.defaultPrevented).toBe(false);
    }
  });

  it('routes and prevents normally outside the editable', () => {
    const e = firePointer(rig.viewport, 'pointerdown', { target: outside, timeStamp: 0 });
    expect(e.defaultPrevented).toBe(true);
    expect(rig.spy.down).toHaveBeenCalledTimes(1);
    for (const type of ['touchstart', 'selectstart', 'contextmenu', 'dragstart']) {
      const ev = fireSimple(outside, type, { touches: { length: 1 } });
      expect(ev.defaultPrevented).toBe(true);
    }
  });
});

describe('router: touch, wheel and mouse', () => {
  beforeEach(() => {
    rig = makeRig();
  });

  it('ignores one finger and pans/pinches with two', () => {
    const t1 = { pointerId: 11, pointerType: 'touch' as const };
    const t2 = { pointerId: 12, pointerType: 'touch' as const };
    firePointer(rig.viewport, 'pointerdown', { ...t1, clientX: 100, clientY: 100, timeStamp: 0 });
    firePointer(rig.viewport, 'pointermove', { ...t1, clientX: 100, clientY: 160, timeStamp: 10 });
    expect(rig.cam.dragBy).not.toHaveBeenCalled();
    expect(rig.spy.down).not.toHaveBeenCalled();
    firePointer(rig.viewport, 'pointerdown', { ...t2, clientX: 200, clientY: 160, timeStamp: 20 });
    firePointer(rig.viewport, 'pointermove', { ...t1, clientX: 100, clientY: 180, timeStamp: 30 });
    firePointer(rig.viewport, 'pointermove', { ...t2, clientX: 200, clientY: 180, timeStamp: 31 });
    expect(rig.cam.begin).toHaveBeenCalledTimes(1);
    firePointer(rig.viewport, 'pointermove', { ...t2, clientX: 260, clientY: 180, timeStamp: 40 });
    // Zoom unlocks on the second consecutive move past the pinch slop and zooms from the next one (B1b-fix 5.2).
    firePointer(rig.viewport, 'pointermove', { ...t2, clientX: 300, clientY: 180, timeStamp: 41 });
    expect(rig.cam.zoomAt).not.toHaveBeenCalled();
    firePointer(rig.viewport, 'pointermove', { ...t1, clientX: 60, clientY: 180, timeStamp: 42 });
    expect(rig.cam.zoomAt).toHaveBeenCalledTimes(1);
    expect(rig.cam.zoomAt.mock.calls[0]?.[0]).toBeCloseTo(240 / 200, 9);
    expect(rig.cam.dragBy).toHaveBeenCalled();
    firePointer(rig.viewport, 'pointerup', { ...t1, timeStamp: 50 });
    expect(rig.cam.release).toHaveBeenCalled();
    // Gesture contacts hold scheduler tokens too (E4; B1b-fix ruling 7.2).
    expect(rig.begin).toHaveBeenCalledTimes(2);
    expect(rig.router.liveTokens).toBe(1);
    firePointer(rig.viewport, 'pointerup', { ...t2, timeStamp: 60 });
    expect(rig.router.liveTokens).toBe(0);
    expect(rig.released).toEqual([1, 2]);
  });

  it('wheel scrolls, ctrl-wheel zooms around the pointer', () => {
    const w = fireSimple(rig.viewport, 'wheel', {
      deltaX: 0,
      deltaY: 30,
      deltaMode: 0,
      clientX: 10,
      clientY: 20,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    expect(w.defaultPrevented).toBe(true);
    expect(rig.cam.scrollBy).toHaveBeenCalledWith(0, 30);
    fireSimple(rig.viewport, 'wheel', {
      deltaX: 0,
      deltaY: -10,
      deltaMode: 0,
      clientX: 10,
      clientY: 20,
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
    });
    const [factor, cx, cy] = rig.cam.zoomAt.mock.calls[0] ?? [];
    expect(factor).toBeGreaterThan(1);
    expect([cx, cy]).toEqual([10, 20]);
  });

  it('one mouse-wheel notch with Ctrl zooms one step, not 2.7 times', () => {
    const notch = {
      deltaX: 0,
      deltaMode: 0,
      clientX: 10,
      clientY: 20,
      ctrlKey: true,
      metaKey: false,
      shiftKey: false,
    };
    fireSimple(rig.viewport, 'wheel', { ...notch, deltaY: -100 });
    fireSimple(rig.viewport, 'wheel', { ...notch, deltaY: 120 });
    fireSimple(rig.viewport, 'wheel', { ...notch, deltaY: -3, deltaMode: 1 });
    expect(rig.cam.zoomAt.mock.calls.map(([f]) => f)).toEqual([
      expect.closeTo(1.25, 9),
      expect.closeTo(0.8, 9),
      expect.closeTo(1.25, 9),
    ]);
  });

  it('WebKit gesture events during a touch never replay their whole scale once the fingers are up', () => {
    const t = { pointerId: 9, pointerType: 'touch' as const, clientX: 50, clientY: 50 };
    fireSimple(rig.viewport, 'gesturestart', { scale: 1 });
    firePointer(rig.viewport, 'pointerdown', { ...t, timeStamp: 0 });
    fireSimple(rig.viewport, 'gesturechange', { scale: 2, clientX: 50, clientY: 50 });
    firePointer(rig.viewport, 'pointerup', { ...t, timeStamp: 10 });
    fireSimple(rig.viewport, 'gesturechange', { scale: 2, clientX: 50, clientY: 50 });
    expect(rig.cam.zoomAt).not.toHaveBeenCalled();
  });

  it('middle mouse pans; left mouse draws', () => {
    const m = { pointerId: 2, pointerType: 'mouse' as const };
    firePointer(rig.viewport, 'pointerdown', {
      ...m,
      button: 1,
      clientX: 100,
      clientY: 100,
      timeStamp: 0,
    });
    firePointer(rig.viewport, 'pointermove', {
      ...m,
      buttons: 4,
      clientX: 90,
      clientY: 70,
      timeStamp: 10,
    });
    firePointer(rig.viewport, 'pointerup', { ...m, timeStamp: 20 });
    expect(rig.cam.begin).toHaveBeenCalledTimes(1);
    expect(rig.cam.dragBy).toHaveBeenCalledWith(-10, -30);
    expect(rig.spy.down).not.toHaveBeenCalled();
    firePointer(rig.viewport, 'pointerdown', { ...m, button: 0, timeStamp: 30 });
    expect(rig.spy.down).toHaveBeenCalledTimes(1);
  });

  it('space-pan turns pen downs into camera drags', () => {
    rig.router.setSpacePanActive(true);
    penStroke(rig, 100);
    expect(rig.spy.down).not.toHaveBeenCalled();
    expect(rig.cam.dragBy).toHaveBeenCalledWith(10, 10);
  });

  it('pen hover reaches onHover and a leave clears it', () => {
    firePointer(rig.viewport, 'pointermove', {
      buttons: 0,
      clientX: 40,
      clientY: 60,
      timeStamp: 1,
    });
    expect(rig.spy.hover.mock.calls[0]?.[0]?.at).toEqual({ x: 20, y: 30 });
    firePointer(rig.viewport, 'pointerleave', { buttons: 0, timeStamp: 2 });
    expect(rig.spy.hover.mock.calls[1]?.[0]).toBeNull();
    expect(rig.markPenSeen).toHaveBeenCalledTimes(1);
  });

  it('inject routes a normalised event without the DOM', () => {
    const base: Omit<RawPointerEvent, 'kind' | 't'> = {
      pointerId: 4,
      pointerType: 'pen',
      button: 0,
      buttons: 1,
      x: 100,
      y: 100,
      width: 1,
      height: 1,
      pressure: 0.5,
      shiftKey: false,
      altKey: false,
      samples: [],
      predicted: [],
    };
    rig.router.inject({ ...base, kind: 'down', t: 0 });
    rig.router.inject({ ...base, kind: 'up', t: 100 });
    expect(rig.spy.down).toHaveBeenCalledTimes(1);
    expect(rig.spy.up).toHaveBeenCalledTimes(1);
  });
});

describe('router: input routing hardening (B1b-fix ruling 7)', () => {
  const t1 = { pointerId: 11, pointerType: 'touch' as const };
  const t2 = { pointerId: 12, pointerType: 'touch' as const };
  /** EditorChrome stand-in: a sibling of the viewport, outside it. */
  let chrome: HTMLElement;

  function setup(opts: Parameters<typeof makeRig>[0] = {}): void {
    rig = makeRig(opts);
    chrome = document.createElement('header');
    document.body.append(chrome);
  }

  /** Two fingers down on the viewport and panning up. */
  function twoFingerPan(t0: number): void {
    firePointer(rig.viewport, 'pointerdown', { ...t1, clientX: 100, clientY: 300, timeStamp: t0 });
    firePointer(rig.viewport, 'pointerdown', {
      ...t2,
      clientX: 200,
      clientY: 300,
      timeStamp: t0 + 1,
    });
    firePointer(rig.viewport, 'pointermove', {
      ...t1,
      clientX: 100,
      clientY: 260,
      timeStamp: t0 + 10,
    });
    firePointer(rig.viewport, 'pointermove', {
      ...t2,
      clientX: 200,
      clientY: 260,
      timeStamp: t0 + 11,
    });
  }

  it('a touch that moves and lifts over the chrome ends, and the next two-finger pan works', () => {
    setup();
    twoFingerPan(0);
    expect(rig.cam.begin).toHaveBeenCalledTimes(1);
    firePointer(chrome, 'pointermove', { ...t2, clientX: 200, clientY: 240, timeStamp: 20 });
    expect(rig.cam.dragBy).toHaveBeenLastCalledWith(0, -10);
    firePointer(rig.viewport, 'pointerup', { ...t1, timeStamp: 30 });
    firePointer(chrome, 'pointerup', { ...t2, timeStamp: 31 });
    expect(rig.router.liveTokens).toBe(0);
    twoFingerPan(100);
    expect(rig.cam.begin).toHaveBeenCalledTimes(2);
    firePointer(rig.viewport, 'pointerup', { ...t1, timeStamp: 130 });
    firePointer(rig.viewport, 'pointerup', { ...t2, timeStamp: 131 });
    expect(rig.router.liveTokens).toBe(0);
  });

  it('a cancel over the chrome ends the contact too', () => {
    setup();
    twoFingerPan(0);
    firePointer(chrome, 'pointercancel', { ...t1, timeStamp: 20 });
    firePointer(chrome, 'pointercancel', { ...t2, timeStamp: 21 });
    expect(rig.cam.release).toHaveBeenCalledTimes(1);
    expect(rig.router.liveTokens).toBe(0);
    twoFingerPan(100);
    expect(rig.cam.begin).toHaveBeenCalledTimes(2);
  });

  it('handles each event once, whether it lands on the viewport or outside it', () => {
    setup();
    firePointer(rig.viewport, 'pointerdown', { timeStamp: 0 });
    firePointer(rig.viewport, 'pointermove', { clientX: 110, timeStamp: 10 });
    firePointer(chrome, 'pointermove', { clientX: 120, timeStamp: 20 });
    expect(rig.spy.move.mock.calls.map((call) => call[0].client.x)).toEqual([110, 120]);
    firePointer(rig.viewport, 'pointerup', { clientX: 120, timeStamp: 30 });
    expect(rig.spy.up).toHaveBeenCalledTimes(1);
    // Once the contact is gone, events for its id outside the viewport reach nothing.
    firePointer(chrome, 'pointermove', { clientX: 130, timeStamp: 40 });
    firePointer(chrome, 'pointerup', { timeStamp: 50 });
    expect(rig.spy.move).toHaveBeenCalledTimes(2);
    expect(rig.spy.up).toHaveBeenCalledTimes(1);
    expect(rig.spy.hover).not.toHaveBeenCalled();
  });

  it('listens on the window only while a contact is down, and not after destroy', () => {
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    try {
      setup();
      const pointerCalls = (spy: typeof add): unknown[][] =>
        spy.mock.calls.filter((call) => call[0].startsWith('pointer'));
      const types = ['pointermove', 'pointerup', 'pointercancel'];
      expect(pointerCalls(add)).toEqual([]);
      firePointer(rig.viewport, 'pointerdown', { ...t1, timeStamp: 0 });
      firePointer(rig.viewport, 'pointerdown', { ...t2, clientX: 200, timeStamp: 1 });
      expect(pointerCalls(add).map((call) => call[0])).toEqual(types);
      expect(pointerCalls(add).every((call) => call[2] === true)).toBe(true);
      firePointer(rig.viewport, 'pointerup', { ...t1, timeStamp: 10 });
      expect(pointerCalls(remove)).toEqual([]);
      firePointer(rig.viewport, 'pointerup', { ...t2, timeStamp: 11 });
      expect(pointerCalls(remove).map((call) => call[0])).toEqual(types);
      penStroke(rig, 100);
      expect(pointerCalls(add)).toHaveLength(6);
      rig.router.destroy();
      expect(pointerCalls(remove)).toHaveLength(6);
      firePointer(rig.viewport, 'pointerdown', { pointerId: 9, timeStamp: 500 });
      expect(pointerCalls(add)).toHaveLength(6);
    } finally {
      add.mockRestore();
      remove.mockRestore();
    }
  });

  it('every contact that is not a palm holds a token, released on lift, cancel and reclassify', () => {
    setup();
    firePointer(rig.viewport, 'pointerdown', { ...t1, timeStamp: 0 });
    firePointer(rig.viewport, 'pointerdown', { ...t2, clientX: 200, timeStamp: 1 });
    expect(rig.router.liveTokens).toBe(2);
    firePointer(rig.viewport, 'pointerup', { ...t1, timeStamp: 10 });
    firePointer(rig.viewport, 'pointercancel', { ...t2, timeStamp: 11 });
    expect(rig.router.liveTokens).toBe(0);
    firePointer(rig.viewport, 'pointerdown', { ...t1, timeStamp: 20 });
    expect(rig.router.liveTokens).toBe(1);
    rig.router.reclassifyAsPalm(t1.pointerId);
    expect(rig.router.liveTokens).toBe(0);
    firePointer(rig.viewport, 'pointerup', { ...t1, timeStamp: 30 });
    const m = { pointerId: 2, pointerType: 'mouse' as const };
    firePointer(rig.viewport, 'pointerdown', { ...m, button: 1, timeStamp: 40 });
    expect(rig.router.liveTokens).toBe(1);
    firePointer(rig.viewport, 'pointerup', { ...m, button: 1, timeStamp: 50 });
    expect(rig.router.liveTokens).toBe(0);
    rig.router.setSpacePanActive(true);
    firePointer(rig.viewport, 'pointerdown', { timeStamp: 60 });
    expect(rig.router.liveTokens).toBe(1);
    firePointer(rig.viewport, 'pointerup', { timeStamp: 70 });
    expect(rig.router.liveTokens).toBe(0);
    expect(rig.begin).toHaveBeenCalledTimes(5);
    expect(rig.released).toEqual([1, 2, 3, 4, 5]);
  });

  it('a held touch holds a token until the shield rejects it or releases it', () => {
    const palm = fakeShield((e) =>
      e.pointerType === 'touch' && e.kind === 'down' ? 'hold' : 'pass',
    );
    setup({ palm: palm.shield });
    firePointer(rig.viewport, 'pointerdown', { ...t1, timeStamp: 0 });
    expect(rig.router.liveTokens).toBe(1);
    palm.hooks().reject(t1.pointerId);
    expect(rig.router.liveTokens).toBe(0);
    firePointer(rig.viewport, 'pointerup', { ...t1, timeStamp: 10 });
    firePointer(rig.viewport, 'pointerdown', { ...t2, timeStamp: 20 });
    palm.hooks().release(t2.pointerId);
    // The replayed down routes it as a gesture contact, which holds one token.
    expect(rig.router.liveTokens).toBe(1);
    firePointer(rig.viewport, 'pointerup', { ...t2, timeStamp: 30 });
    expect(rig.router.liveTokens).toBe(0);
    expect(rig.released).toHaveLength(rig.begin.mock.calls.length);
  });

  it('a gesture contact handed to no tool releases its token', () => {
    const claimOnDown: GestureRecognizer<null> = {
      initial: () => null,
      step: (state, input) => ({
        state,
        effects: input.kind === 'down' ? [{ kind: 'claimTool', id: input.id }] : [],
      }),
    };
    setup({ recognizer: claimOnDown });
    rig.host.tool = () => null;
    firePointer(rig.viewport, 'pointerdown', { ...t1, timeStamp: 0 });
    expect(rig.begin).toHaveBeenCalledTimes(1);
    expect(rig.router.liveTokens).toBe(0);
  });

  it('a rejected palm resting on the glass leaves a one-finger tap to the focused editable (T4)', () => {
    const palm = fakeShield((e) => (e.pointerId === 20 ? 'reject' : 'pass'));
    setup({ palm: palm.shield });
    const layer = document.createElement('div');
    layer.className = 'text-layer';
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    editable.tabIndex = 0;
    layer.append(editable);
    rig.viewport.append(layer);
    editable.focus();
    const palmTouch = { pointerId: 20, pointerType: 'touch' as const };
    const tap = { pointerId: 21, pointerType: 'touch' as const, target: editable };
    firePointer(rig.viewport, 'pointerdown', { ...palmTouch, clientX: 400, timeStamp: 0 });
    firePointer(rig.viewport, 'pointerdown', { ...tap, timeStamp: 10 });
    firePointer(rig.viewport, 'pointerup', { ...tap, timeStamp: 20 });
    expect(palm.seen.map((e) => e.pointerId)).toEqual([20]);
    expect(rig.begin).not.toHaveBeenCalled();
  });

  it('a reject verdict on move reclassifies the contact as a palm and stops its moves', () => {
    let rejectMoves = false;
    const palm = fakeShield((e) => (rejectMoves && e.kind === 'move' ? 'reject' : 'pass'));
    setup({ palm: palm.shield });
    const c = claimSpy();
    rig.setInterceptor(() => c.claim);
    const touch = { pointerId: 5, pointerType: 'touch' as const };
    firePointer(rig.viewport, 'pointerdown', { ...touch, timeStamp: 0 });
    firePointer(rig.viewport, 'pointermove', { ...touch, clientX: 110, timeStamp: 100 });
    expect(c.move).toHaveBeenCalledTimes(1);
    expect(rig.router.liveTokens).toBe(1);
    rejectMoves = true;
    firePointer(rig.viewport, 'pointermove', { ...touch, clientX: 120, timeStamp: 110 });
    rejectMoves = false;
    firePointer(rig.viewport, 'pointermove', { ...touch, clientX: 130, timeStamp: 120 });
    firePointer(rig.viewport, 'pointerup', { ...touch, timeStamp: 130 });
    expect(c.move).toHaveBeenCalledTimes(1);
    expect(c.cancel).toHaveBeenCalledTimes(1);
    expect(c.cancel.mock.calls[0]?.[1]).toBe('palm');
    expect(c.up).not.toHaveBeenCalled();
    expect(rig.router.liveTokens).toBe(0);
  });

  it('a reject verdict on move rejects a held contact and drops its buffer', () => {
    let rejectMoves = false;
    const palm = fakeShield((e) => {
      if (e.pointerType === 'touch' && e.kind === 'down') return 'hold';
      return rejectMoves && e.kind === 'move' ? 'reject' : 'pass';
    });
    setup({ palm: palm.shield });
    const c = claimSpy();
    const asked = vi.fn((_p: ToolPointer) => c.claim);
    rig.setInterceptor(asked);
    const touch = { pointerId: 5, pointerType: 'touch' as const };
    firePointer(rig.viewport, 'pointerdown', { ...touch, timeStamp: 0 });
    expect(rig.router.liveTokens).toBe(1);
    rejectMoves = true;
    firePointer(rig.viewport, 'pointermove', { ...touch, clientX: 120, timeStamp: 10 });
    expect(rig.router.liveTokens).toBe(0);
    // A late release finds no held contact: nothing replays.
    palm.hooks().release(touch.pointerId);
    firePointer(rig.viewport, 'pointerup', { ...touch, timeStamp: 20 });
    expect(asked).not.toHaveBeenCalled();
    expect(c.move).not.toHaveBeenCalled();
    expect(rig.router.liveTokens).toBe(0);
  });
});

describe('router: page owner intent (B1b-fix ruling 8)', () => {
  beforeEach(() => {
    rig = makeRig();
  });

  it('asks for the owner with draws only for a pen or primary mouse contact without space-pan', () => {
    const ownerAt = vi.spyOn(rig.host, 'ownerAt');
    const drawsFor = (fire: () => void): boolean | undefined => {
      ownerAt.mockClear();
      fire();
      return ownerAt.mock.calls[0]?.[2];
    };
    expect(
      drawsFor(() => {
        penStroke(rig, 10);
      }),
    ).toBe(true);
    firePointer(rig.viewport, 'pointerup', { timeStamp: 20 });
    const mouse = { pointerId: 2, pointerType: 'mouse' as const };
    expect(
      drawsFor(() => firePointer(rig.viewport, 'pointerdown', { ...mouse, timeStamp: 30 })),
    ).toBe(true);
    firePointer(rig.viewport, 'pointerup', { ...mouse, timeStamp: 40 });
    expect(
      drawsFor(() =>
        firePointer(rig.viewport, 'pointerdown', { ...mouse, button: 1, timeStamp: 50 }),
      ),
    ).toBe(false);
    firePointer(rig.viewport, 'pointerup', { ...mouse, button: 1, timeStamp: 60 });
    expect(
      drawsFor(() =>
        firePointer(rig.viewport, 'pointerdown', { ...mouse, button: 2, timeStamp: 70 }),
      ),
    ).toBe(false);
    firePointer(rig.viewport, 'pointerup', { ...mouse, button: 2, timeStamp: 80 });
    const touch = { pointerId: 3, pointerType: 'touch' as const };
    expect(
      drawsFor(() => firePointer(rig.viewport, 'pointerdown', { ...touch, timeStamp: 900 })),
    ).toBe(false);
    firePointer(rig.viewport, 'pointerup', { ...touch, timeStamp: 910 });
    rig.router.setSpacePanActive(true);
    expect(
      drawsFor(() => {
        penStroke(rig, 1000);
      }),
    ).toBe(false);
    firePointer(rig.viewport, 'pointerup', { timeStamp: 1010 });
    rig.router.setSpacePanActive(false);
    expect(
      drawsFor(() =>
        firePointer(rig.viewport, 'pointermove', { buttons: 0, clientX: 40, timeStamp: 1100 }),
      ),
    ).toBeUndefined();
    expect(ownerAt).toHaveBeenCalledTimes(1); // the hover asked without an intent
  });
});

describe('router: a touch handed to the tool asks for its page with intent (B1b-fix ruling 17)', () => {
  const touch = { pointerId: 11, pointerType: 'touch' as const };
  /** Hands each touch to the tool on its down, as finger drawing or a long press would later. */
  const claimOnDown: GestureRecognizer<null> = {
    initial: () => null,
    step: (state, input) => ({
      state,
      effects: input.kind === 'down' ? [{ kind: 'claimTool', id: input.id }] : [],
    }),
  };

  /** Fires one event of the touch at client (`x`, `y`). */
  function touchAt(type: string, x: number, y: number, t: number): void {
    firePointer(rig.viewport, type, { ...touch, clientX: x, clientY: y, timeStamp: t });
  }

  beforeEach(() => {
    rig = makeRig({ recognizer: claimOnDown });
  });

  it('over an unopened page raises pageUnavailable once and never reaches the tool', () => {
    // The engine host's contract: a page that is not open owns nothing, and an ask with intent tells the user.
    const pageUnavailable = vi.fn<() => void>();
    const ownerAt = vi.fn((_x: number, _y: number, draws?: boolean): PageAt | null => {
      if (draws === true) pageUnavailable();
      return null;
    });
    rig.host.ownerAt = ownerAt;
    touchAt('pointerdown', 120, 340, 0);
    // The down asks without intent (a gesture touch); the claim asks with it.
    expect(ownerAt.mock.calls).toEqual([
      [120, 340, false],
      [120, 340, true],
    ]);
    expect(rig.router.liveTokens).toBe(0);
    touchAt('pointermove', 160, 380, 10);
    touchAt('pointerup', 160, 380, 20);
    expect(pageUnavailable).toHaveBeenCalledTimes(1);
    expect(rig.spy.down).not.toHaveBeenCalled();
    expect(rig.spy.move).not.toHaveBeenCalled();
    expect(rig.spy.up).not.toHaveBeenCalled();
    expect(rig.router.liveTokens).toBe(0);
    expect(rig.released).toHaveLength(rig.begin.mock.calls.length);
  });

  it('over an open page hands the tool the owner page', () => {
    // The page opens between the down, asked without intent, and the claim, asked with it.
    const ownerAt = vi.fn((x: number, y: number, draws?: boolean): PageAt | null =>
      draws === true ? { pageId: 'p-open', at: { x: x / 2, y: y / 2 } } : null,
    );
    rig.host.ownerAt = ownerAt;
    touchAt('pointerdown', 120, 340, 0);
    expect(ownerAt).toHaveBeenLastCalledWith(120, 340, true);
    expect(rig.spy.down).toHaveBeenCalledTimes(1);
    expect(rig.spy.down.mock.calls[0]?.[0]).toMatchObject({
      pointerId: 11,
      pointerType: 'touch',
      pageId: 'p-open',
      at: { x: 60, y: 170 },
      client: { x: 120, y: 340 },
    });
    touchAt('pointermove', 160, 380, 10);
    touchAt('pointerup', 160, 380, 20);
    expect(rig.spy.move.mock.calls[0]?.[0]).toMatchObject({ pageId: 'p-open' });
    expect(rig.spy.up.mock.calls[0]?.[0]).toMatchObject({ pageId: 'p-open' });
    expect(rig.router.liveTokens).toBe(0);
  });

  it('drops a down-time pointer of another page, so the tool starts on the owner page', () => {
    // An interceptor that claims nothing still builds the down-time pointer, on p1; by the claim, p2 owns the point.
    rig.setInterceptor(() => null);
    rig.host.ownerAt = (x, y, draws) => ({
      pageId: draws === true ? 'p2' : 'p1',
      at: { x: x / 2, y: y / 2 },
    });
    touchAt('pointerdown', 120, 340, 0);
    expect(rig.spy.down).toHaveBeenCalledTimes(1);
    expect(rig.spy.down.mock.calls[0]?.[0]).toMatchObject({ pageId: 'p2', at: { x: 60, y: 170 } });
  });
});

describe('HF4c: focused text box 2-finger pinch handover (Rank 4)', () => {
  function mountFocusedEditable(): HTMLElement {
    const layer = document.createElement('div');
    layer.className = 'text-layer';
    const editor = document.createElement('div');
    editor.setAttribute('contenteditable', 'true');
    editor.tabIndex = 0;
    layer.append(editor);
    rig.viewport.append(layer);
    editor.focus();
    return editor;
  }

  it('keeps 1-finger tap and drag inside a focused text box native', () => {
    rig = makeRig();
    const editor = mountFocusedEditable();
    firePointer(editor, 'pointerdown', {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 100,
      clientY: 100,
      timeStamp: 0,
    });
    firePointer(editor, 'pointermove', {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 140,
      clientY: 100,
      timeStamp: 20,
    });
    firePointer(editor, 'pointerup', {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 140,
      clientY: 100,
      timeStamp: 50,
    });
    expect(rig.cam.begin).not.toHaveBeenCalled();
    expect(rig.cam.dragBy).not.toHaveBeenCalled();
    expect(rig.router.liveTokens).toBe(0);
  });

  it('promotes the first editable touch at its latest position when a second finger lands for a pinch', () => {
    rig = makeRig();
    const editor = mountFocusedEditable();
    // Finger 1 lands at x=100, drifts to x=130 before finger 2 lands at x=210.
    firePointer(editor, 'pointerdown', {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 100,
      clientY: 100,
      timeStamp: 0,
    });
    firePointer(editor, 'pointermove', {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 130,
      clientY: 100,
      timeStamp: 12,
    });
    firePointer(editor, 'pointerdown', {
      pointerId: 3,
      pointerType: 'touch',
      clientX: 210,
      clientY: 100,
      timeStamp: 16,
    });
    // Spread from latest positions (130, 210): distance 80 -> 200.
    for (let i = 1; i <= 4; i += 1) {
      firePointer(editor, 'pointermove', {
        pointerId: 2,
        pointerType: 'touch',
        clientX: 130 - i * 15,
        clientY: 100,
        timeStamp: 16 + i * 16,
      });
      firePointer(editor, 'pointermove', {
        pointerId: 3,
        pointerType: 'touch',
        clientX: 210 + i * 15,
        clientY: 100,
        timeStamp: 17 + i * 16,
      });
    }
    firePointer(editor, 'pointerup', {
      pointerId: 2,
      pointerType: 'touch',
      clientX: 70,
      clientY: 100,
      timeStamp: 120,
    });
    firePointer(editor, 'pointerup', {
      pointerId: 3,
      pointerType: 'touch',
      clientX: 270,
      clientY: 100,
      timeStamp: 121,
    });
    expect(rig.cam.begin).toHaveBeenCalledTimes(1);
    expect(rig.cam.zoomAt).toHaveBeenCalled();
    // First zoom anchor should be near the midpoint of (130, 210) = 170, NOT (100, 210) = 155.
    const firstZoom = rig.cam.zoomAt.mock.calls[0];
    expect(firstZoom?.[1]).toBeCloseTo(170, 0);
    expect(rig.router.liveTokens).toBe(0);
  });

  it('promotes the first editable touch when the second finger lands outside the focused box', () => {
    rig = makeRig();
    const editor = mountFocusedEditable();
    firePointer(editor, 'pointerdown', {
      pointerId: 4,
      pointerType: 'touch',
      clientX: 100,
      clientY: 100,
      timeStamp: 0,
    });
    firePointer(rig.viewport, 'pointerdown', {
      pointerId: 5,
      pointerType: 'touch',
      clientX: 220,
      clientY: 100,
      timeStamp: 10,
    });
    for (let i = 1; i <= 4; i += 1) {
      firePointer(editor, 'pointermove', {
        pointerId: 4,
        pointerType: 'touch',
        clientX: 100 - i * 15,
        clientY: 100,
        timeStamp: 10 + i * 16,
      });
      firePointer(rig.viewport, 'pointermove', {
        pointerId: 5,
        pointerType: 'touch',
        clientX: 220 + i * 15,
        clientY: 100,
        timeStamp: 11 + i * 16,
      });
    }
    firePointer(editor, 'pointerup', {
      pointerId: 4,
      pointerType: 'touch',
      clientX: 40,
      clientY: 100,
      timeStamp: 120,
    });
    firePointer(rig.viewport, 'pointerup', {
      pointerId: 5,
      pointerType: 'touch',
      clientX: 280,
      clientY: 100,
      timeStamp: 121,
    });
    expect(rig.cam.begin).toHaveBeenCalledTimes(1);
    expect(rig.cam.zoomAt).toHaveBeenCalled();
    expect(rig.router.liveTokens).toBe(0);
  });

  it('clears editableTouches when an editable touch lifts outside the viewport (no ghost finger)', () => {
    rig = makeRig();
    const editor = mountFocusedEditable();
    const chrome = document.createElement('header');
    document.body.append(chrome);
    // Finger 1 starts inside focused editable, drags outside, and lifts over chrome.
    firePointer(editor, 'pointerdown', {
      pointerId: 10,
      pointerType: 'touch',
      clientX: 100,
      clientY: 100,
      timeStamp: 0,
    });
    firePointer(chrome, 'pointerup', {
      pointerId: 10,
      pointerType: 'touch',
      clientX: 100,
      clientY: 10,
      timeStamp: 40,
    });
    // Subsequent 1-finger tap inside focused editable stays native with 0 live tokens.
    firePointer(editor, 'pointerdown', {
      pointerId: 11,
      pointerType: 'touch',
      clientX: 110,
      clientY: 100,
      timeStamp: 100,
    });
    expect(rig.router.liveTokens).toBe(0);
    firePointer(editor, 'pointerup', {
      pointerId: 11,
      pointerType: 'touch',
      clientX: 110,
      clientY: 100,
      timeStamp: 140,
    });
    expect(rig.cam.begin).not.toHaveBeenCalled();
    expect(rig.router.liveTokens).toBe(0);
    // Subsequent 1-finger drag on canvas does not pair with a ghost finger.
    firePointer(rig.viewport, 'pointerdown', {
      pointerId: 12,
      pointerType: 'touch',
      clientX: 200,
      clientY: 300,
      timeStamp: 200,
    });
    firePointer(rig.viewport, 'pointermove', {
      pointerId: 12,
      pointerType: 'touch',
      clientX: 200,
      clientY: 200,
      timeStamp: 230,
    });
    firePointer(rig.viewport, 'pointerup', {
      pointerId: 12,
      pointerType: 'touch',
      clientX: 200,
      clientY: 200,
      timeStamp: 260,
    });
    expect(rig.cam.begin).not.toHaveBeenCalled();
    expect(rig.router.liveTokens).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// HF7: canvas controls (`data-nen-canvas-control`) inside the viewport
// ---------------------------------------------------------------------------------------------------------------

describe('router: canvas controls (HF7)', () => {
  let button: HTMLButtonElement;
  let label: HTMLSpanElement;
  let clicks: number;

  /** A control below the page (client y < 0 has no page in the rig, like the add-page end card). */
  function mountControl(r: Rig): void {
    button = document.createElement('button');
    button.type = 'button';
    button.setAttribute(CANVAS_CONTROL_ATTRIBUTE, '');
    label = document.createElement('span');
    label.textContent = 'Add new page';
    button.append(label);
    r.viewport.append(button);
    clicks = 0;
    button.addEventListener('click', () => {
      clicks += 1;
    });
  }

  /** A platform-style click, as a browser sends one after a tap. */
  function platformClick(): MouseEvent {
    const e = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 });
    label.dispatchEvent(e);
    return e;
  }

  function withElementFromPoint(el: Element | null, run: () => void): void {
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => el });
    try {
      run();
    } finally {
      delete (document as { elementFromPoint?: unknown }).elementFromPoint;
    }
  }

  it('a pen tap on a control presses it once and never reaches the tool', () => {
    rig = makeRig();
    mountControl(rig);
    const pen = { pointerId: 5, pointerType: 'pen' as const, target: label };
    firePointer(rig.viewport, 'pointerdown', { ...pen, clientX: 100, clientY: -40, timeStamp: 0 });
    expect(rig.router.contacts()).toEqual([{ id: 5, type: 'pen', route: 'ignored', startT: 0 }]);
    firePointer(rig.viewport, 'pointermove', { ...pen, clientX: 106, clientY: -36, timeStamp: 40 });
    expect(clicks).toBe(0);
    firePointer(rig.viewport, 'pointerup', { ...pen, clientX: 104, clientY: -38, timeStamp: 120 });
    expect(clicks).toBe(1);
    expect(rig.spy.down).not.toHaveBeenCalled();
    expect(rig.spy.move).not.toHaveBeenCalled();
    expect(rig.spy.up).not.toHaveBeenCalled();
    expect(rig.router.contacts()).toEqual([]);
    expect(rig.router.liveTokens).toBe(0);
    // The platform click that follows the pen tap is dropped; one press, one page.
    expect(platformClick().defaultPrevented).toBe(true);
    expect(clicks).toBe(1);
  });

  it('a pen on a control over a page still never draws', () => {
    rig = makeRig();
    mountControl(rig);
    const pen = { pointerId: 6, pointerType: 'pen' as const, target: label };
    firePointer(rig.viewport, 'pointerdown', { ...pen, clientX: 100, clientY: 100, timeStamp: 0 });
    firePointer(rig.viewport, 'pointerup', { ...pen, clientX: 100, clientY: 100, timeStamp: 80 });
    expect(rig.spy.down).not.toHaveBeenCalled();
    expect(clicks).toBe(1);
  });

  it('a pen drag past tap slop or a pen held past the long-press time presses nothing', () => {
    rig = makeRig();
    mountControl(rig);
    const cfg = rig.host.config();
    const pen = { pointerType: 'pen' as const, target: label };
    // Drag out and back: the farthest drift counts, not the lift point.
    firePointer(rig.viewport, 'pointerdown', {
      ...pen,
      pointerId: 1,
      clientX: 100,
      clientY: -40,
      timeStamp: 0,
    });
    firePointer(rig.viewport, 'pointermove', {
      ...pen,
      pointerId: 1,
      clientX: 100 + cfg.tapSlopPt + 1,
      clientY: -40,
      timeStamp: 30,
    });
    firePointer(rig.viewport, 'pointerup', {
      ...pen,
      pointerId: 1,
      clientX: 100,
      clientY: -40,
      timeStamp: 60,
    });
    // Lift past slop with no move in between.
    firePointer(rig.viewport, 'pointerdown', {
      ...pen,
      pointerId: 2,
      clientX: 100,
      clientY: -40,
      timeStamp: 1000,
    });
    firePointer(rig.viewport, 'pointerup', {
      ...pen,
      pointerId: 2,
      clientX: 100,
      clientY: -40 - cfg.tapSlopPt - 1,
      timeStamp: 1050,
    });
    // A long press.
    firePointer(rig.viewport, 'pointerdown', {
      ...pen,
      pointerId: 3,
      clientX: 100,
      clientY: -40,
      timeStamp: 2000,
    });
    firePointer(rig.viewport, 'pointerup', {
      ...pen,
      pointerId: 3,
      clientX: 100,
      clientY: -40,
      timeStamp: 2000 + cfg.longPressMs,
    });
    expect(clicks).toBe(0);
    expect(rig.spy.down).not.toHaveBeenCalled();
    // Their platform clicks are dropped too.
    platformClick();
    expect(clicks).toBe(0);
  });

  it('a pen cancel or a lifecycle exit on a control presses nothing', () => {
    rig = makeRig();
    mountControl(rig);
    const pen = { pointerType: 'pen' as const, target: label };
    firePointer(rig.viewport, 'pointerdown', {
      ...pen,
      pointerId: 1,
      clientX: 100,
      clientY: -40,
      timeStamp: 0,
    });
    firePointer(rig.viewport, 'pointercancel', {
      ...pen,
      pointerId: 1,
      clientX: 100,
      clientY: -40,
      timeStamp: 30,
    });
    firePointer(rig.viewport, 'pointerdown', {
      ...pen,
      pointerId: 2,
      clientX: 100,
      clientY: -40,
      timeStamp: 100,
    });
    window.dispatchEvent(new Event('blur'));
    expect(rig.router.contacts()).toEqual([]);
    firePointer(rig.viewport, 'pointerup', {
      ...pen,
      pointerId: 2,
      clientX: 100,
      clientY: -40,
      timeStamp: 130,
    });
    expect(clicks).toBe(0);
  });

  it('a mouse on a control reaches no tool, is not captured and keeps its own platform click', () => {
    rig = makeRig();
    mountControl(rig);
    const capture = vi.fn();
    Object.defineProperty(rig.viewport, 'setPointerCapture', {
      configurable: true,
      value: capture,
    });
    const mouse = { pointerId: 1, pointerType: 'mouse' as const, target: label };
    firePointer(rig.viewport, 'pointerdown', {
      ...mouse,
      clientX: 100,
      clientY: 100,
      timeStamp: 0,
    });
    firePointer(rig.viewport, 'pointerup', { ...mouse, clientX: 100, clientY: 100, timeStamp: 80 });
    expect(rig.spy.down).not.toHaveBeenCalled();
    expect(capture).not.toHaveBeenCalled();
    // The engine does not press for a mouse; the browser's click does, once.
    expect(clicks).toBe(0);
    expect(platformClick().defaultPrevented).toBe(false);
    expect(clicks).toBe(1);
  });

  it("a recogniser 'press' clicks the control under the point once and drops the touch's platform click", () => {
    const pressAt = { x: 100, y: -40 };
    const recognizer: GestureRecognizer<null> = {
      initial: () => null,
      step: (state, input) => ({
        state,
        effects: input.kind === 'up' ? [{ kind: 'press', point: pressAt }] : [],
      }),
    };
    rig = makeRig({ recognizer });
    mountControl(rig);
    const finger = { pointerId: 21, pointerType: 'touch' as const, target: label };
    withElementFromPoint(label, () => {
      firePointer(rig.viewport, 'pointerdown', {
        ...finger,
        clientX: 100,
        clientY: -40,
        timeStamp: 0,
      });
      firePointer(rig.viewport, 'pointerup', {
        ...finger,
        clientX: 100,
        clientY: -40,
        timeStamp: 90,
      });
    });
    expect(clicks).toBe(1);
    expect(platformClick().defaultPrevented).toBe(true);
    expect(clicks).toBe(1);
    // After the window, a keyboard or VoiceOver click (no contact) presses again.
    rig.setNow(CONTROL_CLICK_WINDOW_MS + 1);
    expect(platformClick().defaultPrevented).toBe(false);
    expect(clicks).toBe(2);
  });

  it("a 'press' with no control under the point does nothing", () => {
    const recognizer: GestureRecognizer<null> = {
      initial: () => null,
      step: (state, input) => ({
        state,
        effects: input.kind === 'up' ? [{ kind: 'press', point: { x: 5, y: 5 } }] : [],
      }),
    };
    rig = makeRig({ recognizer });
    mountControl(rig);
    withElementFromPoint(rig.viewport, () => {
      firePointer(rig.viewport, 'pointerdown', {
        pointerId: 2,
        pointerType: 'touch',
        timeStamp: 0,
      });
      firePointer(rig.viewport, 'pointerup', { pointerId: 2, pointerType: 'touch', timeStamp: 50 });
    });
    expect(clicks).toBe(0);
  });

  it('drops the platform click of a touch the engine rejected (pen lockout, palm) on a control', () => {
    const shield = fakeShield((e) => (e.width > 100 ? 'reject' : 'pass'));
    rig = makeRig({ palm: shield.shield });
    mountControl(rig);
    // Pen lockout: a touch right after a pen stroke is ignored by the router.
    penStroke(rig, 50);
    firePointer(rig.viewport, 'pointerup', {
      pointerId: 1,
      clientX: 110,
      clientY: 110,
      timeStamp: 60,
    });
    firePointer(rig.viewport, 'pointerdown', {
      pointerId: 30,
      pointerType: 'touch',
      clientX: 100,
      clientY: -40,
      timeStamp: 100,
      target: label,
    });
    firePointer(rig.viewport, 'pointerup', {
      pointerId: 30,
      pointerType: 'touch',
      clientX: 100,
      clientY: -40,
      timeStamp: 150,
      target: label,
    });
    expect(platformClick().defaultPrevented).toBe(true);
    // A palm the shield rejects at down.
    rig.setNow(5000);
    firePointer(rig.viewport, 'pointerdown', {
      pointerId: 31,
      pointerType: 'touch',
      clientX: 100,
      clientY: -40,
      timeStamp: 5000,
      width: 115,
      height: 125,
      target: label,
    });
    firePointer(rig.viewport, 'pointerup', {
      pointerId: 31,
      pointerType: 'touch',
      clientX: 100,
      clientY: -40,
      timeStamp: 5060,
      target: label,
    });
    expect(platformClick().defaultPrevented).toBe(true);
    expect(clicks).toBe(0);
  });

  it('a touch that lifts outside the viewport still starts its click window', () => {
    rig = makeRig();
    mountControl(rig);
    const outside = document.createElement('div');
    document.body.append(outside);
    firePointer(rig.viewport, 'pointerdown', {
      pointerId: 40,
      pointerType: 'touch',
      clientX: 100,
      clientY: -40,
      timeStamp: 0,
      target: label,
    });
    rig.setNow(20_000); // past the hold limit: only the lift's window can drop the click now
    firePointer(outside, 'pointerup', { pointerId: 40, pointerType: 'touch', timeStamp: 20_000 });
    expect(platformClick().defaultPrevented).toBe(true);
    rig.setNow(20_000 + CONTROL_CLICK_WINDOW_MS);
    expect(platformClick().defaultPrevented).toBe(false);
    expect(clicks).toBe(1);
  });
});

// PEN-STOP: the camera is stopped before a tool action's first point is mapped to the page.
describe('router: the Pencil stops the page', () => {
  beforeEach(() => {
    rig = makeRig();
  });

  const down = (init: PointerInit = {}) => {
    firePointer(rig.viewport, 'pointerdown', { clientX: 100, clientY: 200, timeStamp: 1, ...init });
  };
  const up = (init: PointerInit = {}) => {
    firePointer(rig.viewport, 'pointerup', { clientX: 100, clientY: 200, timeStamp: 50, ...init });
  };

  it.each(['pen', 'mouse'] as const)(
    'holds before the first mapping of a %s stroke and lets go after the tool',
    (pointerType) => {
      const toPage = vi.spyOn(rig.host, 'toPage');
      const ownerAt = vi.spyOn(rig.host, 'ownerAt');
      down({ pointerType });
      const held = rig.cam.hold.mock.invocationCallOrder[0] ?? Infinity;
      expect(held).toBeLessThan(ownerAt.mock.invocationCallOrder[0] ?? 0);
      expect(held).toBeLessThan(toPage.mock.invocationCallOrder[0] ?? 0);
      expect(rig.cam.unhold).not.toHaveBeenCalled();
      up({ pointerType });
      expect(rig.cam.unhold).toHaveBeenCalledTimes(1);
      expect(rig.cam.unhold.mock.invocationCallOrder[0]).toBeGreaterThan(
        rig.spy.up.mock.invocationCallOrder[0] ?? Infinity,
      );
    },
  );

  it('holds for a selection claim (lasso) as for a tool', () => {
    rig.setInterceptor(() => claimSpy().claim);
    down();
    expect(rig.cam.hold).toHaveBeenCalledTimes(1);
    up();
    expect(rig.cam.unhold).toHaveBeenCalledTimes(1);
  });

  it('lets go when the contact is cancelled or the window blurs', () => {
    down();
    firePointer(rig.viewport, 'pointercancel', { timeStamp: 20 });
    expect(rig.cam.unhold).toHaveBeenCalledTimes(1);
    down({ timeStamp: 100 });
    rig.router.endAll();
    expect(rig.cam.unhold).toHaveBeenCalledTimes(2);
  });

  it('leaves the camera alone for a hover, a touch and a right button', () => {
    firePointer(rig.viewport, 'pointermove', { clientX: 10, clientY: 10, timeStamp: 1 });
    down({ pointerType: 'touch', pointerId: 2, timeStamp: 1000 });
    up({ pointerType: 'touch', pointerId: 2, timeStamp: 1010 });
    down({ pointerType: 'mouse', button: 2, pointerId: 3, timeStamp: 2000 });
    expect(rig.cam.hold).not.toHaveBeenCalled();
    expect(rig.cam.unhold).not.toHaveBeenCalled();
  });
});
