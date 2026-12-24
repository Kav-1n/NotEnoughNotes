import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Point } from '@/lib/pure/geometry';
import type { GestureActionKey } from '@/model';
import { resolveInputConfig } from '../input/config';
import type { GestureConfig, GestureContact, GestureInput } from '../input/gesture';
import {
  initialRecognizerState,
  stepRecognizer,
  tickRecognizer,
  type OneFingerMode,
  type RecognizerEffect,
  type RecognizerEnv,
  type RecognizerState,
  type RecognizerStep,
} from './recognizer';

const CONFIG = resolveInputConfig();

type ActionEffect = Extract<RecognizerEffect, { readonly kind: 'action' }>;

interface EnvState {
  mode: OneFingerMode;
  actions: Record<GestureActionKey, string | null>;
  holdDelayMs: number;
  textTool: boolean;
  textEditing: boolean;
  disabled: Set<string>;
  empty: (p: Point) => boolean;
  page: (p: Point) => boolean;
  lastPenAt: number;
  penBusyUntil: number;
  /** Touch ids whose tap another layer owned at their down (`RecognizerEnv.tapOwned`). */
  owned: Set<number>;
  /** `RecognizerEnv.pullRoom` (NEN-PULL-ADD): `null` when the note's end is out of view. */
  pullRoom: number | null;
}

/** The shipped defaults (`DEFAULT_GESTURES`) as `resolveGestureAction` returns them: `'none'` is `null`. */
function defaultActions(): Record<GestureActionKey, string | null> {
  return {
    'touch.tap2': 'history.undo',
    'touch.tap3': 'history.redo',
    'touch.doubleTap2': null,
    'touch.doubleTap3': null,
    'touch.hold2': 'history.undo',
    'touch.hold3': 'history.redo',
    'touch.longPress1': 'menu.context',
    'touch.tap4': null,
  };
}

function envState(over: Partial<EnvState> = {}): EnvState {
  return {
    mode: 'scroll',
    actions: defaultActions(),
    holdDelayMs: 600,
    textTool: false,
    textEditing: false,
    disabled: new Set(),
    empty: () => true,
    page: () => true,
    lastPenAt: Number.NEGATIVE_INFINITY,
    penBusyUntil: Number.NEGATIVE_INFINITY,
    owned: new Set(),
    pullRoom: null,
    ...over,
  };
}

/**
 * Drives the pure recogniser the way the router does: it keeps the touch list, applies `timer` effects as one pending
 * router timer (fired before any later input), and takes a touch out of the list once a tool claims it.
 */
class Driver {
  state: RecognizerState = initialRecognizerState();
  timerAt = Number.POSITIVE_INFINITY;
  /** Every non-timer effect, in order. */
  readonly log: RecognizerEffect[] = [];
  /** Every `timer` effect's `at`, in order. */
  readonly timers: number[] = [];
  /** `false`: the router timer never fires on its own (a late timer); the next input runs the deadlines. */
  autoTick = true;
  readonly env: RecognizerEnv;
  private readonly live = new Map<number, GestureContact>();

  constructor(
    readonly s: EnvState = envState(),
    readonly config: GestureConfig = CONFIG,
  ) {
    this.env = {
      oneFingerMode: () => s.mode,
      action: (key) => s.actions[key],
      holdDelayMs: () => s.holdDelayMs,
      textTool: () => s.textTool,
      textEditing: () => s.textEditing,
      enabled: (id) => !s.disabled.has(id),
      emptyAt: (p) => s.empty(p),
      pageAt: (p) => s.page(p),
      lastPenAt: () => s.lastPenAt,
      penBusy: (t) => t < s.penBusyUntil,
      tapOwned: (id) => s.owned.has(id),
      pullRoom: () => s.pullRoom,
    };
  }

  private apply(step: RecognizerStep): void {
    this.state = step.state;
    for (const e of step.effects) {
      if (e.kind === 'timer') {
        this.timerAt = e.at;
        this.timers.push(e.at);
        continue;
      }
      if (e.kind === 'claimTool') this.live.delete(e.id);
      this.log.push(e);
    }
  }

  /** The router timer fires for every deadline up to `t` (before `t` when not `inclusive`). */
  wait(t: number, inclusive = true): void {
    for (let guard = 0; guard < 200; guard += 1) {
      const at = this.timerAt;
      if (!(inclusive ? at <= t : at < t)) return;
      this.timerAt = Number.POSITIVE_INFINITY;
      this.apply(tickRecognizer(this.state, at, this.config, this.env));
    }
    throw new Error('the recogniser timer never settled');
  }

  step(input: GestureInput): void {
    if (this.autoTick) this.wait(input.t, false);
    this.apply(stepRecognizer(this.state, input, this.config, this.env));
  }

  contacts(): GestureContact[] {
    return [...this.live.values()];
  }

  down(id: number, x: number, y: number, t: number): void {
    this.live.set(id, { id, x, y, t });
    this.step({ kind: 'down', id, t, contacts: this.contacts() });
  }

  /** Hands two touches to the recogniser at once, as the router does after a draw-mode handover. */
  handBack(first: GestureContact, second: GestureContact): void {
    this.live.set(first.id, first);
    this.live.set(second.id, second);
    this.step({ kind: 'down', id: second.id, t: second.t, contacts: this.contacts() });
  }

  move(id: number, x: number, y: number, t: number): void {
    if (!this.live.has(id)) return;
    this.live.set(id, { id, x, y, t });
    this.step({ kind: 'move', t, contacts: this.contacts() });
  }

  up(id: number, t: number, kind: 'up' | 'cancel' = 'up'): void {
    if (!this.live.delete(id)) return;
    this.step({ kind, id, t, contacts: this.contacts() });
  }

  cancel(id: number, t: number): void {
    this.up(id, t, 'cancel');
  }

  penDown(t: number): void {
    this.step({ kind: 'penDown', t });
  }

  tap(id: number, x: number, y: number, t: number, holdMs = 50): void {
    this.down(id, x, y, t);
    this.up(id, t + holdMs);
  }

  actions(): ActionEffect[] {
    return this.log.filter((e): e is ActionEffect => e.kind === 'action');
  }

  kinds(): string[] {
    return this.log.map((e) => e.kind);
  }

  take(): RecognizerEffect[] {
    return this.log.splice(0, this.log.length);
  }
}

function driver(over: Partial<EnvState> = {}): Driver {
  return new Driver(envState(over));
}

function action(
  gesture: ActionEffect['gesture'],
  actionId: string,
  point: Point,
  detail?: ActionEffect['detail'],
): ActionEffect {
  return detail === undefined
    ? { kind: 'action', gesture, actionId, point }
    : { kind: 'action', gesture, actionId, point, detail };
}

describe('[GEST-1][TXT-1] 1-finger tap (ADR-0006 §3, J11)', () => {
  it('selects at the down point once the arrival window closes', () => {
    const d = driver();
    d.down(1, 100, 200, 0);
    d.up(1, 50);
    expect(d.log).toEqual([]);
    d.wait(74);
    expect(d.log).toEqual([]);
    d.wait(75);
    expect(d.log).toEqual([action('tap1', 'selection.selectAt', { x: 100, y: 200 })]);
    // The long-press deadline at down, then the tap deadline; nothing after the tap fired.
    expect(d.timers).toEqual([450, 75]);
    expect(d.timerAt).toBe(Number.POSITIVE_INFINITY);
  });

  it('inserts a text box with the Text tool, blurring a focused text box first', () => {
    const d = driver({ textTool: true, textEditing: true });
    d.tap(1, 30, 40, 0);
    d.wait(1000);
    expect(d.log).toEqual([
      { kind: 'blurText' },
      action('tap1', 'text.insertAt', { x: 30, y: 40 }),
    ]);
  });

  it('fires at the lift when the finger lifts after the arrival window', () => {
    const d = driver();
    d.down(1, 10, 10, 0);
    d.up(1, 100);
    expect(d.actions()).toEqual([action('tap1', 'selection.selectAt', { x: 10, y: 10 })]);
  });

  it.each([
    [240, 1],
    [241, 0],
  ])('a %i ms touch gives %i taps (tapMaxDurationMs 240)', (ms, taps) => {
    const d = driver();
    d.tap(1, 10, 10, 0, ms);
    d.wait(5000);
    expect(d.actions()).toHaveLength(taps);
  });

  it.each([
    [12, 1],
    [12.01, 0],
  ])('a %f pt drift gives %i taps in Nothing mode (tapSlopPt 12)', (drift, taps) => {
    const d = driver({ mode: 'nothing' });
    d.down(1, 100, 100, 0);
    d.move(1, 100 + drift, 100, 20);
    d.up(1, 40);
    d.wait(5000);
    expect(d.actions()).toHaveLength(taps);
    if (taps === 1)
      expect(d.actions()[0]).toEqual(action('tap1', 'selection.selectAt', { x: 100, y: 100 }));
    else expect(d.log).toEqual([{ kind: 'dragEnd', mode: 'nothing' }]);
  });

  it('suppresses the tap when a pen event falls between the touch-down and the deadline', () => {
    for (const [pen, taps] of [
      [-1, 1],
      [0, 0],
      [60, 0],
      [75, 0],
    ] as const) {
      const d = driver({ lastPenAt: pen });
      d.tap(1, 10, 10, 0);
      d.wait(1000);
      expect(d.actions(), `pen at ${String(pen)}`).toHaveLength(taps);
    }
  });

  it('a second touch inside the arrival window cancels the first tap', () => {
    const d = driver();
    d.tap(1, 100, 100, 0, 30);
    d.tap(2, 300, 300, 50, 30);
    d.wait(1000);
    expect(d.actions()).toEqual([action('tap1', 'selection.selectAt', { x: 300, y: 300 })]);
  });

  it('a touch landing exactly at the deadline still cancels it (deadlines before an input fire first)', () => {
    const d = driver();
    d.tap(1, 100, 100, 0, 30);
    d.down(2, 300, 300, 75);
    d.up(2, 400);
    expect(d.actions()).toEqual([]);
  });
});

describe('[GEST-1] empty-canvas double tap (J11)', () => {
  function doubleTap(over: Partial<EnvState>, gapMs: number, dx: number): Driver {
    const d = driver(over);
    d.tap(1, 100, 100, 0);
    d.wait(75);
    d.take();
    // The first tap lifted at 50; the second lands `gapMs` later.
    d.tap(2, 100 + dx, 100, 50 + gapMs);
    d.wait(5000);
    return d;
  }

  it('toggles zoom when the second tap starts within 300 ms and 24 pt of the first', () => {
    const d = doubleTap({}, 300, 24);
    expect(d.log).toEqual([{ kind: 'toggleZoom', point: { x: 124, y: 100 } }]);
  });

  it.each([
    ['301 ms apart', 301, 24],
    ['24.01 pt apart', 300, 24.01],
  ])('is a plain tap %s', (_label, gap, dx) => {
    const d = doubleTap({}, gap, dx);
    expect(d.log).toEqual([action('tap1', 'selection.selectAt', { x: 100 + dx, y: 100 })]);
  });

  it.each<[string, Partial<EnvState>, string]>([
    ['over ink', { empty: () => false }, 'selection.selectAt'],
    ['with the Text tool', { textTool: true }, 'text.insertAt'],
    ['in Draw mode off a page', { mode: 'draw', page: () => false }, 'selection.selectAt'],
  ])('never zooms %s', (_label, over, id) => {
    const d = doubleTap(over, 100, 0);
    expect(d.log).toEqual([action('tap1', id, { x: 100, y: 100 })]);
  });

  it('a third tap after the zoom starts over', () => {
    const d = doubleTap({}, 100, 0);
    d.take();
    d.tap(3, 100, 100, 300);
    d.wait(5000);
    expect(d.log).toEqual([action('tap1', 'selection.selectAt', { x: 100, y: 100 })]);
  });
});

describe('[GEST-1] a gesture between two 1-finger taps breaks the double tap (B12-fix ruling 3)', () => {
  const SELECT = action('tap1', 'selection.selectAt', { x: 100, y: 100 });

  /**
   * A 1-finger tap on empty canvas at (100, 100) from 0 to `firstLiftT` ms, then `between`, then a second 1-finger tap
   * at the same point from `secondT` to `secondT + 20` ms, inside the double-tap window of the first lift. Returns the
   * effects of `between` and of the second tap.
   */
  function tapAround(
    d: Driver,
    between: (d: Driver) => void,
    secondT: number,
    firstLiftT = 20,
  ): { readonly between: RecognizerEffect[]; readonly after: RecognizerEffect[] } {
    d.tap(1, 100, 100, 0, firstLiftT);
    d.wait(75);
    expect(d.take()).toEqual([SELECT]);
    between(d);
    const mid = d.take();
    expect(secondT - firstLiftT).toBeLessThanOrEqual(d.config.doubleTapWindowMs);
    d.tap(9, 100, 100, secondT, 20);
    d.wait(secondT + 5000);
    return { between: mid, after: d.take() };
  }

  it('P8b: a 2-finger Undo (90–120 ms) between the taps', () => {
    const r = tapAround(
      driver(),
      (d) => {
        d.down(2, 100, 100, 90);
        d.down(3, 200, 100, 100);
        d.up(2, 110);
        d.up(3, 120);
      },
      210,
    );
    expect(r.between).toEqual([action('undo2', 'history.undo', { x: 150, y: 100 })]);
    expect(r.after).toEqual([SELECT]);
  });

  it('P8b: a 1-finger scroll (90–150 ms) between the taps', () => {
    const r = tapAround(
      driver(),
      (d) => {
        d.down(2, 100, 100, 90);
        d.move(2, 100, 130, 110);
        d.move(2, 100, 160, 130);
        d.up(2, 150);
      },
      210,
    );
    expect(r.between.map((e) => e.kind)).toEqual(expect.arrayContaining(['scroll1', 'dragEnd']));
    expect(r.after).toEqual([SELECT]);
  });

  it('a 1-finger drag in Nothing mode between the taps', () => {
    const r = tapAround(
      driver({ mode: 'nothing' }),
      (d) => {
        d.down(2, 100, 100, 90);
        d.move(2, 100, 130, 110);
        d.up(2, 150);
      },
      210,
    );
    expect(r.between).toEqual([{ kind: 'dragEnd', mode: 'nothing' }]);
    expect(r.after).toEqual([SELECT]);
  });

  it('a cancelled touch between the taps', () => {
    const r = tapAround(
      driver(),
      (d) => {
        d.down(2, 100, 100, 90);
        d.cancel(2, 120);
      },
      210,
    );
    expect(r.between).toEqual([]);
    expect(r.after).toEqual([SELECT]);
  });

  it('a long press between the taps (a 1000 ms double-tap window makes it reachable)', () => {
    // With the shipped 300 ms window and 450 ms long press, no long press fits between two taps of a double tap.
    const r = tapAround(
      new Driver(envState(), { ...CONFIG, doubleTapWindowMs: 1000 }),
      (d) => {
        d.down(2, 100, 100, 90);
        d.wait(540);
        d.up(2, 600);
      },
      700,
    );
    expect(r.between).toEqual([action('longPress1', 'menu.context', { x: 100, y: 100 })]);
    expect(r.after).toEqual([SELECT]);
  });

  it('a still touch held past tapMaxDurationMs (241 ms, no long press) between the taps', () => {
    // Reachable with the shipped values: the first tap lifts at 70 and fires at 75, the still touch runs 80–321, and
    // the second tap lands 260 ms after the first lift.
    const r = tapAround(
      driver(),
      (d) => {
        d.down(2, 100, 100, 80);
        d.up(2, 321);
      },
      330,
      70,
    );
    expect(r.between).toEqual([]);
    expect(r.after).toEqual([SELECT]);
  });

  it('two plain taps still zoom (the clears touch only intervening gestures)', () => {
    const r = tapAround(driver(), () => undefined, 210);
    expect(r.between).toEqual([]);
    expect(r.after).toEqual([{ kind: 'toggleZoom', point: { x: 100, y: 100 } }]);
  });
});

describe('[GEST-1] 1-finger long press', () => {
  it('runs touch.longPress1 at the finger after 450 ms and ends the sequence', () => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.wait(449);
    expect(d.log).toEqual([]);
    d.wait(450);
    expect(d.log).toEqual([action('longPress1', 'menu.context', { x: 100, y: 100 })]);
    d.up(1, 600);
    d.wait(5000);
    expect(d.actions()).toHaveLength(1);
  });

  it.each([
    [9.99, 1],
    [10, 0],
  ])('a %f pt drift gives %i long presses (longPressDriftPt 10)', (drift, n) => {
    const d = driver({ mode: 'nothing' });
    d.down(1, 100, 100, 0);
    d.move(1, 100, 100 + drift, 100);
    d.wait(1000);
    expect(d.actions()).toHaveLength(n);
  });

  it('does not fire while the pen is busy', () => {
    const d = driver({ penBusyUntil: 1000 });
    d.down(1, 100, 100, 0);
    d.wait(2000);
    expect(d.log).toEqual([]);
  });

  it('schedules nothing when the long-press action is off', () => {
    const s = envState();
    s.actions['touch.longPress1'] = null;
    const d = new Driver(s);
    d.down(1, 100, 100, 0);
    expect(d.timers).toEqual([]);
    d.wait(2000);
    expect(d.log).toEqual([]);
  });

  it('blurs a focused text box first', () => {
    const d = driver({ textEditing: true });
    d.down(1, 5, 6, 0);
    d.wait(450);
    expect(d.log).toEqual([
      { kind: 'blurText' },
      action('longPress1', 'menu.context', { x: 5, y: 6 }),
    ]);
  });
});

describe('[GEST-1] 1-finger Scroll mode', () => {
  it('claims the camera past 8 pt, pans from there and flings on a fast lift', () => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.move(1, 100, 108, 5);
    expect(d.log).toEqual([]);
    d.move(1, 100, 108.01, 10);
    expect(d.take()).toEqual([
      { kind: 'claimCamera', ids: [1] },
      { kind: 'claimed', ids: [1], since: 0, join: false },
      { kind: 'scroll1' },
    ]);
    d.move(1, 100, 130, 20);
    const pan = d.take();
    expect(pan).toHaveLength(1);
    expect(pan[0]).toMatchObject({ kind: 'pan', dx: 0 });
    expect(pan[0]?.kind === 'pan' ? pan[0].dy : 0).toBeCloseTo(21.99, 6);
    d.up(1, 30);
    const end = d.take();
    expect(end.map((e) => e.kind)).toEqual(['momentum', 'dragEnd']);
    expect(end[1]).toEqual({ kind: 'dragEnd', mode: 'scroll' });
    d.wait(5000);
    expect(d.actions()).toEqual([]);
  });

  it.each([
    ['0.05 pt/ms', 104, 180, 'release'],
    ['just over 0.05 pt/ms', 104.01, 180, 'momentum'],
    ['a sample 81 ms old', 104.01, 181, 'release'],
  ])('lifting at %s ends with %s (momentum window 80 ms)', (_label, y, liftT, kind) => {
    const d = driver();
    d.down(1, 0, 0, 0);
    d.move(1, 0, 9, 10);
    d.move(1, 0, 100, 100);
    d.move(1, 0, y, 180);
    d.take();
    d.up(1, liftT);
    expect(d.kinds()).toEqual([kind, 'dragEnd']);
  });

  it('blurs a focused text box before it claims the camera', () => {
    const d = driver({ textEditing: true });
    d.down(1, 0, 0, 0);
    d.move(1, 0, 20, 10);
    expect(d.kinds()).toEqual(['blurText', 'claimCamera', 'claimed', 'scroll1']);
  });

  it('a cancel releases the camera without dragEnd', () => {
    const d = driver();
    d.down(1, 0, 0, 0);
    d.move(1, 0, 20, 10);
    d.take();
    d.cancel(1, 20);
    expect(d.log).toEqual([{ kind: 'release' }]);
  });

  it('scrolling cancels the long press', () => {
    const d = driver();
    d.down(1, 0, 0, 0);
    d.move(1, 0, 20, 10);
    d.wait(2000);
    expect(d.actions()).toEqual([]);
  });
});

describe('[GEST-1] 1-finger Draw and Nothing modes', () => {
  it('Draw on a page hands the touch to the tool at once, blurring a text box first', () => {
    const d = driver({ mode: 'draw', textEditing: true });
    d.down(1, 50, 50, 0);
    expect(d.log).toEqual([{ kind: 'blurText' }, { kind: 'claimTool', id: 1 }]);
    expect(d.state.phase).toBe('idle');
    expect(d.state.tracks).toEqual([]);
    expect(d.timers).toEqual([]);
  });

  it('Draw off a page acts as Nothing: a drag reports dragEnd and a tap still selects', () => {
    const d = driver({ mode: 'draw', page: () => false });
    d.down(1, 50, 50, 0);
    d.move(1, 80, 50, 10);
    d.up(1, 20);
    expect(d.log).toEqual([{ kind: 'dragEnd', mode: 'nothing' }]);
    d.take();
    d.tap(2, 10, 10, 100);
    d.wait(1000);
    expect(d.log).toEqual([action('tap1', 'selection.selectAt', { x: 10, y: 10 })]);
  });

  it('Nothing never claims the camera; a cancelled drag reports nothing', () => {
    const d = driver({ mode: 'nothing' });
    d.down(1, 50, 50, 0);
    d.move(1, 150, 50, 10);
    d.cancel(1, 20);
    d.wait(1000);
    expect(d.log).toEqual([]);
  });
});

describe('[GEST-1][TXT-1] a first finger whose tap another layer owns (B5 armed handle)', () => {
  /** A driver whose touches `ids` were owned at their down (`RecognizerEnv.tapOwned`). */
  function owning(ids: readonly number[], over: Partial<EnvState> = {}): Driver {
    return driver({ owned: new Set(ids), ...over });
  }

  it('runs no tap action and schedules no long press', () => {
    const d = owning([1]);
    d.down(1, 100, 100, 0);
    expect(d.timers).toEqual([]);
    d.up(1, 50);
    d.wait(5000);
    expect(d.log).toEqual([]);
    // Held past the long-press time, still nothing.
    d.down(1, 100, 100, 6000);
    d.wait(8000);
    d.up(1, 8000);
    expect(d.log).toEqual([]);
  });

  it('inserts no text box with the Text tool and blurs nothing', () => {
    const d = owning([1], { textTool: true, textEditing: true });
    d.tap(1, 30, 40, 0);
    d.wait(1000);
    expect(d.log).toEqual([]);
  });

  it('pairs with no double tap on either side', () => {
    // A plain tap, then the owned one: the first still selects, the second neither zooms nor selects.
    const after = owning([2]);
    after.tap(1, 100, 100, 0);
    after.wait(75);
    expect(after.take()).toEqual([action('tap1', 'selection.selectAt', { x: 100, y: 100 })]);
    after.tap(2, 100, 100, 150);
    after.wait(5000);
    expect(after.log).toEqual([]);
    // The owned tap first: the next plain tap is a plain tap, not the second of a double tap.
    const before = owning([1]);
    before.tap(1, 100, 100, 0);
    before.tap(2, 100, 100, 150);
    before.wait(5000);
    expect(before.log).toEqual([action('tap1', 'selection.selectAt', { x: 100, y: 100 })]);
  });

  it('scrolls without blurring a focused text box, so the armed handle outlives the scroll', () => {
    const d = owning([1], { textEditing: true });
    d.down(1, 0, 0, 0);
    d.move(1, 0, 20, 10);
    expect(d.kinds()).toEqual(['claimCamera', 'claimed', 'scroll1']);
    d.up(1, 20);
    d.wait(5000);
    expect(d.log.map((e) => e.kind)).not.toContain('blurText');
  });

  it('gets no Draw-mode claim: the touch acts as Nothing', () => {
    const d = owning([1], { mode: 'draw' });
    d.down(1, 50, 50, 0);
    expect(d.log).toEqual([]);
    d.move(1, 80, 50, 10);
    d.up(1, 20);
    expect(d.log).toEqual([{ kind: 'dragEnd', mode: 'nothing' }]);
    d.take();
    // The next touch is not owned and draws as usual.
    d.down(2, 50, 50, 100);
    expect(d.log).toEqual([{ kind: 'claimTool', id: 2 }]);
  });

  it.each<[string, (d: Driver) => void]>([
    [
      'a 1-finger scroll',
      (d) => {
        d.down(1, 100, 100, 0);
        d.move(1, 100, 120, 10);
        d.move(1, 100, 160, 30);
        d.up(1, 40);
      },
    ],
    [
      'a 2-finger tap',
      (d) => {
        d.down(1, 100, 100, 0);
        d.down(2, 200, 100, 20);
        d.up(1, 100);
        d.up(2, 120);
      },
    ],
    [
      'a 2-finger hold',
      (d) => {
        d.down(1, 100, 100, 0);
        d.down(2, 200, 100, 20);
        d.wait(1000);
        d.up(1, 1000);
        d.up(2, 1010);
      },
    ],
    [
      'a pinch',
      (d) => {
        d.down(1, 100, 100, 0);
        d.down(2, 200, 100, 20);
        d.move(1, 60, 100, 40);
        d.move(2, 240, 100, 40);
        d.move(1, 20, 100, 60);
        d.move(2, 280, 100, 60);
        d.up(1, 80);
        d.up(2, 90);
      },
    ],
  ])('keeps %s exactly as without an owner', (_label, script) => {
    const plain = driver();
    script(plain);
    plain.wait(5000);
    const owned = owning([1, 2]);
    script(owned);
    owned.wait(5000);
    expect(plain.log.length).toBeGreaterThan(0);
    expect(owned.log).toEqual(plain.log);
  });

  it('forgets the ownership when the next sequence starts', () => {
    const d = owning([1]);
    d.tap(1, 100, 100, 0);
    d.wait(1000);
    expect(d.log).toEqual([]);
    d.tap(2, 300, 300, 1000);
    d.wait(2000);
    expect(d.log).toEqual([action('tap1', 'selection.selectAt', { x: 300, y: 300 })]);
    d.take();
    d.down(3, 10, 10, 3000);
    d.wait(3450);
    expect(d.log).toEqual([action('longPress1', 'menu.context', { x: 10, y: 10 })]);
  });
});

describe('[GEST-1][HIST-1] 2-, 3- and 4-finger taps', () => {
  it('a 2-finger tap undoes and a 3-finger tap redoes, at the centroid of the downs', () => {
    const two = driver();
    two.down(1, 100, 100, 0);
    two.down(2, 200, 100, 20);
    two.up(1, 100);
    two.up(2, 120);
    expect(two.log).toEqual([action('undo2', 'history.undo', { x: 150, y: 100 })]);

    const three = driver();
    three.down(1, 0, 0, 0);
    three.down(2, 90, 0, 10);
    three.down(3, 0, 90, 20);
    three.up(1, 100);
    three.up(2, 110);
    three.up(3, 120);
    expect(three.log).toEqual([action('redo3', 'history.redo', { x: 30, y: 30 })]);
  });

  it.each([
    [75, 1],
    [76, 0],
  ])('a second finger %i ms after the first gives %i taps (multiFingerArrivalMs 75)', (gap, n) => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.down(2, 200, 100, gap);
    d.up(1, gap + 50);
    d.up(2, gap + 60);
    d.wait(5000);
    expect(d.actions()).toHaveLength(n);
  });

  it.each([
    [240, 1],
    [241, 0],
  ])('the last lift %i ms after the last down gives %i taps (tapMaxDurationMs 240)', (ms, n) => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.down(2, 200, 100, 20);
    d.up(1, 100);
    d.up(2, 20 + ms);
    d.wait(5000);
    expect(d.actions()).toHaveLength(n);
  });

  it.each([
    [8, 1],
    [8.01, 0],
  ])('a finger moving %f pt gives %i taps (panSlopPt 8 starts the pan)', (dy, n) => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.down(2, 200, 100, 20);
    d.move(1, 100, 100 + dy, 40);
    d.up(1, 100);
    d.up(2, 120);
    d.wait(5000);
    expect(d.actions()).toHaveLength(n);
    if (n === 0) expect(d.kinds()).toContain('claimCamera');
  });

  it('a 4-finger tap runs touch.tap4 when it is bound and nothing when it is off', () => {
    for (const bound of ['view.focusToggle', null]) {
      const s = envState();
      s.actions['touch.tap4'] = bound;
      const d = new Driver(s);
      for (let i = 1; i <= 4; i += 1) d.down(i, i * 40, 100, i * 10);
      for (let i = 1; i <= 4; i += 1) d.up(i, 100 + i * 10);
      d.wait(5000);
      expect(d.log).toEqual(bound === null ? [] : [action('tap4', bound, { x: 100, y: 100 })]);
    }
  });

  it('five fingers belong to iPadOS', () => {
    const d = driver();
    for (let i = 1; i <= 5; i += 1) d.down(i, i * 40, 100, i * 5);
    expect(d.state.phase).toBe('done');
    for (let i = 1; i <= 5; i += 1) d.up(i, 100 + i);
    d.wait(5000);
    expect(d.log).toEqual([]);
  });

  it('three fingers while a text box is edited belong to iPadOS; two still undo', () => {
    const three = driver({ textEditing: true });
    three.down(1, 0, 0, 0);
    three.down(2, 50, 0, 5);
    three.down(3, 100, 0, 10);
    expect(three.state.phase).toBe('done');
    three.up(1, 50);
    three.up(2, 51);
    three.up(3, 52);
    three.wait(5000);
    expect(three.log).toEqual([]);

    const two = driver({ textEditing: true });
    two.down(1, 0, 0, 0);
    two.down(2, 50, 0, 5);
    two.up(1, 50);
    two.up(2, 60);
    expect(two.actions()).toEqual([action('undo2', 'history.undo', { x: 25, y: 0 })]);
  });

  it('three late fingers end the sequence', () => {
    const d = driver();
    d.down(1, 0, 0, 0);
    d.down(2, 50, 0, 100);
    d.down(3, 100, 0, 110);
    expect(d.state.phase).toBe('done');
  });

  it('a palm cancel of one finger drops the tap', () => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.down(2, 200, 100, 20);
    d.cancel(1, 50);
    d.up(2, 60);
    d.wait(5000);
    expect(d.log).toEqual([]);
  });
});

describe('[GEST-1][HIST-1] 2- and 3-finger double taps', () => {
  function twoFingerTap(d: Driver, t: number): void {
    d.down(1, 100, 100, t);
    d.down(2, 200, 100, t + 10);
    d.up(1, t + 50);
    d.up(2, t + 60);
  }

  it('the Double choice (tap2 off, doubleTap2 undo) undoes on the second tap only', () => {
    const s = envState();
    s.actions['touch.tap2'] = null;
    s.actions['touch.doubleTap2'] = 'history.undo';
    const d = new Driver(s);
    twoFingerTap(d, 0);
    d.wait(359);
    expect(d.log).toEqual([]);
    twoFingerTap(d, 360);
    expect(d.log).toEqual([action('undo2', 'history.undo', { x: 150, y: 100 }, { double: true })]);
    d.wait(5000);
    expect(d.actions()).toHaveLength(1);
  });

  it('a lone tap waits doubleTapWindowMs, then runs the single action (nothing when it is off)', () => {
    for (const single of ['history.undo', null]) {
      const s = envState();
      s.actions['touch.tap2'] = single;
      s.actions['touch.doubleTap2'] = 'view.fitWidth';
      const d = new Driver(s);
      twoFingerTap(d, 0);
      d.wait(359);
      expect(d.log).toEqual([]);
      d.wait(360);
      expect(d.log).toEqual(single === null ? [] : [action('undo2', single, { x: 150, y: 100 })]);
    }
  });

  it.each([
    [300, ['view.fitWidth']],
    [301, ['history.undo']],
  ])('a second tap %i ms after the first lift gives %j', (gap, ids) => {
    const s = envState();
    s.actions['touch.doubleTap2'] = 'view.fitWidth';
    const d = new Driver(s);
    twoFingerTap(d, 0);
    // The first tap lifted at 60; the second sequence starts `gap` later.
    twoFingerTap(d, 60 + gap);
    expect(d.actions().map((a) => a.actionId)).toEqual(ids);
  });

  it('a 3-finger double tap runs touch.doubleTap3', () => {
    const s = envState();
    s.actions['touch.doubleTap3'] = 'history.redoAll';
    const d = new Driver(s);
    for (const t0 of [0, 200]) {
      d.down(1, 0, 0, t0);
      d.down(2, 30, 0, t0 + 5);
      d.down(3, 60, 0, t0 + 10);
      d.up(1, t0 + 50);
      d.up(2, t0 + 55);
      d.up(3, t0 + 60);
    }
    expect(d.log).toEqual([action('redo3', 'history.redoAll', { x: 30, y: 0 }, { double: true })]);
  });

  it('a different finger count does not pair: the pending single runs first', () => {
    const s = envState();
    s.actions['touch.doubleTap2'] = 'view.fitWidth';
    const d = new Driver(s);
    twoFingerTap(d, 0);
    d.down(1, 0, 0, 100);
    d.down(2, 30, 0, 105);
    d.down(3, 60, 0, 110);
    d.up(1, 150);
    d.up(2, 155);
    d.up(3, 160);
    expect(d.actions().map((a) => a.gesture)).toEqual(['undo2', 'redo3']);
  });
});

describe('[GEST-1][HIST-1] 2- and 3-finger hold (HIST-1)', () => {
  function hold(d: Driver, fingers = 2, t = 0): void {
    for (let i = 1; i <= fingers; i += 1) d.down(i, i * 50, 100, t + (i - 1) * 10);
  }

  it('steps after hold.delayMs, then every holdRepeatMs, and its lift is no tap', () => {
    const d = driver();
    hold(d);
    // The second finger landed at 10: the first step is due at 610.
    d.wait(609);
    expect(d.log).toEqual([]);
    d.wait(610);
    expect(d.log).toEqual([
      action('undo2', 'history.undo', { x: 75, y: 100 }, { hold: true, count: 1 }),
    ]);
    d.wait(729);
    expect(d.actions()).toHaveLength(1);
    d.wait(730);
    d.wait(850);
    expect(d.actions().map((a) => a.detail?.count)).toEqual([1, 2, 3]);
    d.up(1, 900);
    d.up(2, 910);
    d.wait(5000);
    expect(d.actions()).toHaveLength(3);
  });

  it('uses the synced hold.delayMs', () => {
    const d = driver({ holdDelayMs: 400 });
    hold(d);
    d.wait(409);
    expect(d.log).toEqual([]);
    d.wait(410);
    expect(d.actions()).toHaveLength(1);
  });

  it('reports the gesture once with count 0 when the action is disabled, then stops', () => {
    const d = driver();
    d.s.disabled.add('history.undo');
    hold(d);
    d.wait(5000);
    expect(d.log).toEqual([
      action('undo2', 'history.undo', { x: 75, y: 100 }, { hold: true, count: 0 }),
    ]);
    d.up(1, 6000);
    d.up(2, 6001);
    expect(d.actions()).toHaveLength(1);
  });

  it.each([
    [12, 2],
    [12.01, 1],
  ])('a %f pt drift in a 3-finger hold gives %i steps (tapSlopPt 12)', (dx, steps) => {
    const d = driver();
    hold(d, 3);
    d.wait(620);
    d.move(1, 50 + dx, 100, 630);
    d.wait(740);
    expect(d.actions()).toHaveLength(steps);
  });

  // Fingers at (50, 100) and (100, 100): one moving along x changes the distance, both moving along y the midpoint.
  it.each([
    ['distance', 4, 0, 2],
    ['distance', 4.01, 0, 1],
    ['midpoint', 0, 4, 2],
    ['midpoint', 0, 4.01, 1],
  ])(
    'a 2-finger hold: %s moved %f/%f pt gives %i steps (holdStillPt 4)',
    (_what, dx, dy, steps) => {
      const d = driver();
      hold(d);
      d.wait(610);
      d.move(1, 50 - dx, 100 + dy, 620);
      if (dy !== 0) d.move(2, 100, 100 + dy, 621);
      d.wait(730);
      expect(d.actions()).toHaveLength(steps);
    },
  );

  it('a third finger while holding ends the hold', () => {
    const d = driver();
    hold(d);
    d.wait(610);
    d.down(3, 300, 100, 650);
    d.wait(5000);
    expect(d.actions()).toHaveLength(1);
    expect(d.state.phase).toBe('done');
  });

  it('a 3-finger hold redoes', () => {
    const d = driver();
    hold(d, 3);
    d.wait(620);
    expect(d.log).toEqual([
      action('redo3', 'history.redo', { x: 100, y: 100 }, { hold: true, count: 1 }),
    ]);
  });

  it('late fingers and a pan schedule no hold', () => {
    const late = driver();
    late.down(1, 50, 100, 0);
    late.down(2, 100, 100, 76);
    late.wait(5000);
    expect(late.actions()).toEqual([]);

    const pan = driver();
    hold(pan);
    pan.move(1, 50, 120, 100);
    pan.wait(5000);
    expect(pan.actions()).toEqual([]);
  });
});

describe('[GEST-1][HIST-1] a 2-finger hold needs still fingers (T14d)', () => {
  /** Touch noise in pt, repeating; small against every slop. */
  const NOISE = [0, 0.6, -0.4, 0.3, -0.7, 0.5, -0.2, 0.4] as const;
  const noise = (i: number): number => NOISE[i % NOISE.length] ?? 0;

  /**
   * Fingers 1 (x 300) and 2 (x 500) as an iPad reports them: one event per finger every 16.7 ms, each moving along x at
   * its own speed (pt/s) from `from` to `to` ms, with noise.
   */
  function trace(d: Driver, v1: number, v2: number, from: number, to: number): void {
    for (let i = Math.ceil(from / 16.7); i * 16.7 <= to; i += 1) {
      const t = i * 16.7;
      const s = (t - from) / 1000;
      d.move(1, 300 + v1 * s + noise(i), 400 + noise(i + 3), t);
      d.move(2, 500 + v2 * s + noise(i + 5), 400 + noise(i + 1), t + 1);
    }
  }

  function land(d: Driver): void {
    d.down(1, 300, 400, 0);
    d.down(2, 500, 400, 10);
  }

  const zooms = (d: Driver): boolean => d.kinds().includes('zoom');

  it.each([
    ['apart', -5, 5],
    ['together', 5, -5],
    ['apart with one finger planted', 0, 10],
  ])('a pinch that starts slowly, %s, zooms and undoes nothing', (_name, v1, v2) => {
    const d = driver();
    land(d);
    trace(d, v1, v2, 17, 2500);
    d.wait(2600);
    expect(d.actions()).toEqual([]);
    expect(zooms(d)).toBe(true);
  });

  it('a slow two-finger pan undoes nothing and pans', () => {
    const d = driver();
    land(d);
    trace(d, 9, 9, 17, 2000);
    d.wait(2100);
    expect(d.actions()).toEqual([]);
    expect(d.kinds()).toContain('pan');
  });

  it('a pinch that stops again before the pan slop undoes nothing', () => {
    const d = driver();
    land(d);
    trace(d, -15, 15, 17, 200);
    d.wait(5000);
    expect(d.actions()).toEqual([]);
  });

  it('a pause in the middle of a running pinch undoes nothing', () => {
    const d = driver();
    land(d);
    trace(d, -40, 40, 17, 400);
    d.wait(5000);
    expect(d.actions()).toEqual([]);
    expect(zooms(d)).toBe(true);
  });

  it('in Draw with a text box edited, a slow pinch undoes no typing', () => {
    const d = driver({ mode: 'draw', textEditing: true });
    // The router hands the first finger back from the draw stroke when the second one lands.
    d.handBack({ id: 1, x: 300, y: 400, t: 0 }, { id: 2, x: 500, y: 400, t: 10 });
    trace(d, -5, 5, 17, 2500);
    d.wait(2600);
    expect(d.actions()).toEqual([]);
    expect(zooms(d)).toBe(true);
  });

  it('a deliberate hold with still, noisy fingers keeps repeating Undo', () => {
    const d = driver();
    land(d);
    trace(d, 0, 0, 17, 900);
    d.wait(900);
    expect(d.actions().map((a) => a.detail?.count)).toEqual([1, 2, 3]);
  });

  it('a slow pinch after the hold has fired stops the repeats', () => {
    const d = driver();
    land(d);
    d.wait(610);
    trace(d, -10, 10, 620, 2000);
    d.wait(5000);
    // The fingers part at 20 pt/s from where they were at 610 ms: at most two more steps before that reads as a pinch.
    expect(d.actions().length).toBeLessThanOrEqual(3);
  });
});

describe('[GEST-1] 2-finger pan and pinch', () => {
  it('claims the camera once, pans and flings', () => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.down(2, 200, 100, 10);
    d.move(1, 100, 110, 20);
    expect(d.take()).toEqual([
      { kind: 'claimCamera', ids: [1, 2] },
      { kind: 'claimed', ids: [1, 2], since: 0, join: false },
    ]);
    expect(d.state.phase).toBe('panPinch');
    d.move(2, 200, 110, 30);
    expect(d.take()).toEqual([{ kind: 'pan', dx: 0, dy: 5 }]);
    d.up(1, 40);
    expect(d.take()).toEqual([{ kind: 'momentum', vx: 0, vy: 0.5 }]);
    expect(d.state.phase).toBe('done');
    d.up(2, 50);
    d.wait(5000);
    expect(d.log).toEqual([]);
  });

  function pinchIn(d: Driver): void {
    d.down(1, 100, 100, 0);
    d.down(2, 300, 100, 10);
    d.move(2, 285, 100, 110);
    d.move(2, 270, 100, 120);
    d.move(2, 255, 100, 130);
  }

  it('zooms once unlocked and reports a fast closing pinch', () => {
    const d = driver();
    pinchIn(d);
    const zoom = d.log.filter((e) => e.kind === 'zoom');
    expect(zoom).toHaveLength(1);
    expect(zoom[0]).toMatchObject({ kind: 'zoom', cx: 185, cy: 100 });
    expect(zoom[0]?.kind === 'zoom' ? zoom[0].factor : 0).toBeCloseTo(155 / 170, 9);
    d.take();
    d.up(2, 140);
    expect(d.log.at(-1)).toEqual({ kind: 'pinchEnd', fast: true });
  });

  it('a pinch that rested before the lift is not fast; a pure pan reports no pinchEnd', () => {
    const rested = driver();
    pinchIn(rested);
    rested.take();
    rested.up(2, 300);
    expect(rested.log).toEqual([{ kind: 'release' }, { kind: 'pinchEnd', fast: false }]);

    const pan = driver();
    pan.down(1, 100, 100, 0);
    pan.down(2, 200, 100, 10);
    pan.move(1, 100, 120, 20);
    pan.move(2, 200, 120, 30);
    pan.up(1, 300);
    expect(pan.kinds()).not.toContain('pinchEnd');
  });

  it('a cancel during a pinch releases without pinchEnd', () => {
    const d = driver();
    pinchIn(d);
    d.take();
    d.cancel(2, 140);
    expect(d.log).toEqual([{ kind: 'release' }]);
  });

  it('a third finger ends the pan (iPadOS owns it)', () => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.down(2, 200, 100, 10);
    d.move(1, 100, 120, 20);
    d.take();
    d.down(3, 300, 100, 200);
    expect(d.log).toEqual([{ kind: 'release' }]);
    expect(d.state.phase).toBe('done');
    d.take();
    d.move(1, 100, 200, 210);
    d.up(1, 220);
    d.up(2, 230);
    d.up(3, 240);
    d.wait(5000);
    expect(d.log).toEqual([]);
  });

  it('a second finger joining a 1-finger scroll continues as a 2-finger pan without a jump', () => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.move(1, 100, 120, 20);
    d.take();
    d.down(2, 200, 120, 40);
    expect(d.take()).toEqual([{ kind: 'claimed', ids: [2], since: 40, join: true }]);
    expect(d.state.phase).toBe('panPinch');
    d.move(2, 200, 130, 50);
    expect(d.take()).toEqual([{ kind: 'pan', dx: 0, dy: 5 }]);
  });

  it('a scroll joined by two handed-back touches at once releases the camera', () => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.move(1, 100, 120, 20);
    d.take();
    d.handBack({ id: 2, x: 200, y: 100, t: 30 }, { id: 3, x: 300, y: 100, t: 40 });
    expect(d.log).toEqual([{ kind: 'release' }]);
    expect(d.state.phase).toBe('done');
  });
});

describe('[GEST-1] pen down (ADR-0006 §1)', () => {
  it('releases a running scroll and drops the rest of the sequence', () => {
    const d = driver();
    d.down(1, 0, 0, 0);
    d.move(1, 0, 20, 10);
    d.take();
    d.penDown(20);
    expect(d.log).toEqual([{ kind: 'release' }]);
    d.move(1, 0, 60, 30);
    d.up(1, 40);
    d.wait(5000);
    expect(d.log).toEqual([{ kind: 'release' }]);
  });

  it('releases a 2-finger pan', () => {
    const d = driver();
    d.down(1, 100, 100, 0);
    d.down(2, 200, 100, 10);
    d.move(1, 100, 120, 20);
    d.take();
    d.penDown(30);
    expect(d.log).toEqual([{ kind: 'release' }]);
  });

  it('still runs a finished 2-finger tap that waits for its double', () => {
    const s = envState();
    s.actions['touch.doubleTap2'] = 'view.fitWidth';
    const d = new Driver(s);
    d.down(1, 100, 100, 0);
    d.down(2, 200, 100, 10);
    d.up(1, 50);
    d.up(2, 60);
    d.penDown(100);
    expect(d.log).toEqual([action('undo2', 'history.undo', { x: 150, y: 100 })]);
  });

  it('drops a pending 1-finger tap, a long press and a hold', () => {
    const tap = driver();
    tap.tap(1, 10, 10, 0, 30);
    tap.penDown(40);
    tap.wait(5000);
    expect(tap.log).toEqual([]);

    const press = driver();
    press.down(1, 10, 10, 0);
    press.penDown(100);
    press.wait(5000);
    expect(press.log).toEqual([]);

    const held = driver();
    held.down(1, 10, 10, 0);
    held.down(2, 60, 10, 10);
    held.penDown(100);
    held.wait(5000);
    expect(held.log).toEqual([]);
  });

  it('with no touch down it leaves the recogniser idle', () => {
    const d = driver();
    d.penDown(10);
    expect(d.state.phase).toBe('idle');
    expect(d.log).toEqual([]);
  });
});

describe('[GEST-1] deadlines and the router timer', () => {
  it('a late timer still runs the deadlines, in order, before the next input', () => {
    const d = driver();
    d.autoTick = false;
    d.tap(1, 10, 10, 0, 30);
    d.down(2, 500, 500, 200);
    expect(d.log).toEqual([action('tap1', 'selection.selectAt', { x: 10, y: 10 })]);
  });

  it('a late hold timer steps once and counts the next step from now', () => {
    const d = driver();
    d.down(1, 50, 100, 0);
    d.down(2, 100, 100, 10);
    d.autoTick = false;
    // The router timer comes 390 ms late: one step, then the next one 120 ms later.
    d.timerAt = Number.POSITIVE_INFINITY;
    const step = tickRecognizer(d.state, 1000, d.config, d.env);
    expect(step.effects.filter((e) => e.kind === 'action')).toHaveLength(1);
    expect(step.effects.at(-1)).toEqual({ kind: 'timer', at: 1120 });
  });

  it('a tick with nothing due changes nothing', () => {
    const d = driver();
    const step = tickRecognizer(d.state, 100, d.config, d.env);
    expect(step.effects).toEqual([]);
    expect(step.state.phase).toBe('idle');
  });

  it('starts every sequence from the initial state', () => {
    expect(initialRecognizerState()).toBe(initialRecognizerState());
    expect(Object.isFrozen(initialRecognizerState())).toBe(true);
    expect(initialRecognizerState().timerAt).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('[GEST-1] draw-mode handover window (ADR-0006 §2 rule 8)', () => {
  it.each([
    [250, 1],
    [251, 0],
  ])('a finger handed back %i ms after the first down gives %i taps (handoverMs 250)', (t, n) => {
    const d = driver({ mode: 'draw' });
    d.handBack({ id: 1, x: 100, y: 100, t: 0 }, { id: 2, x: 200, y: 100, t });
    d.up(1, t + 50);
    d.up(2, t + 60);
    d.wait(5000);
    expect(d.actions()).toHaveLength(n);
    if (n === 1)
      expect(d.actions()[0]).toEqual(action('undo2', 'history.undo', { x: 150, y: 100 }));
  });
});

describe('[GEST-1] random touch streams (fast-check)', () => {
  type Op =
    | { readonly kind: 'down'; readonly id: number; readonly x: number; readonly y: number }
    | { readonly kind: 'move'; readonly id: number; readonly dx: number; readonly dy: number }
    | { readonly kind: 'up' | 'cancel'; readonly id: number }
    | { readonly kind: 'pen' };

  const coord = fc.integer({ min: 0, max: 800 });
  const delta = fc.integer({ min: -40, max: 40 });
  const id = fc.integer({ min: 1, max: 5 });
  const op: fc.Arbitrary<Op> = fc.oneof(
    {
      weight: 3,
      arbitrary: fc.record({ kind: fc.constant('down' as const), id, x: coord, y: coord }),
    },
    {
      weight: 5,
      arbitrary: fc.record({ kind: fc.constant('move' as const), id, dx: delta, dy: delta }),
    },
    { weight: 3, arbitrary: fc.record({ kind: fc.constant('up' as const), id }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('cancel' as const), id }) },
    { weight: 1, arbitrary: fc.record({ kind: fc.constant('pen' as const) }) },
  );
  const stream = fc.array(fc.tuple(op, fc.integer({ min: 0, max: 400 })), { maxLength: 60 });
  const mode = fc.constantFrom<OneFingerMode>('scroll', 'draw', 'nothing');

  it('never leaves the camera driven, pans only while driven and ends idle', () => {
    fc.assert(
      fc.property(stream, mode, fc.boolean(), (ops, m, doubles) => {
        const s = envState({ mode: m, page: (p) => p.x < 600 });
        if (doubles) {
          s.actions['touch.doubleTap2'] = 'view.fitWidth';
          s.actions['touch.tap4'] = 'view.focusToggle';
        }
        const d = new Driver(s);
        const pos = new Map<number, Point>();
        let t = 0;
        for (const [o, gap] of ops) {
          t += gap;
          if (o.kind === 'pen') d.penDown(t);
          else if (o.kind === 'down') {
            if (pos.has(o.id)) continue;
            pos.set(o.id, { x: o.x, y: o.y });
            d.down(o.id, o.x, o.y, t);
          } else if (o.kind === 'move') {
            const p = pos.get(o.id);
            if (p === undefined) continue;
            const next = { x: p.x + o.dx, y: p.y + o.dy };
            pos.set(o.id, next);
            d.move(o.id, next.x, next.y, t);
          } else {
            if (!pos.delete(o.id)) continue;
            d.up(o.id, t, o.kind);
          }
        }
        for (const k of [...pos.keys()]) {
          t += 10;
          d.up(k, t);
        }
        d.wait(t + 10_000);

        let driven = false;
        const allowed = new Set([
          'selection.selectAt',
          'text.insertAt',
          'history.undo',
          'history.redo',
          'menu.context',
          'view.fitWidth',
          'view.focusToggle',
        ]);
        d.log.forEach((e, i) => {
          switch (e.kind) {
            case 'claimCamera':
              expect(driven).toBe(false);
              driven = true;
              break;
            case 'claimed': {
              const prev = d.log[i - 1];
              if (e.join) expect(driven).toBe(true);
              else expect(prev).toEqual({ kind: 'claimCamera', ids: e.ids });
              break;
            }
            case 'pan':
            case 'zoom':
              expect(driven).toBe(true);
              break;
            case 'momentum':
            case 'release':
              expect(driven).toBe(true);
              driven = false;
              break;
            case 'action':
              expect(allowed.has(e.actionId)).toBe(true);
              break;
            default:
              break;
          }
        });
        expect(driven).toBe(false);
        expect(d.state.phase).toBe('idle');
        expect(d.state.tracks).toEqual([]);
        expect(d.timerAt).toBe(Number.POSITIVE_INFINITY);
      }),
      { numRuns: 300, seed: 1208 },
    );
  });
});

describe('[GEST-1] HF7: a 1-finger tap on a canvas control presses it', () => {
  /** The add-page end card sits below the last page: no page and empty canvas under it. */
  function onCard(over: Partial<EnvState> = {}): Driver {
    const d = driver({ page: (p) => p.y < 500, ...over });
    d.env.controlAt = (p) => p.y >= 600 && p.y <= 660;
    return d;
  }

  it.each(['scroll', 'draw', 'nothing'] as const)(
    'in %s mode a tap presses the control at the down point, with no tap1 action',
    (mode) => {
      const d = onCard({ mode });
      d.down(1, 300, 630, 0);
      d.up(1, 60);
      d.wait(5000);
      expect(d.log).toEqual([{ kind: 'press', point: { x: 300, y: 630 } }]);
    },
  );

  it('blurs a focused text box first, and presses instead of inserting a text box', () => {
    const d = onCard({ textTool: true, textEditing: true });
    d.tap(1, 300, 630, 0);
    d.wait(5000);
    expect(d.log).toEqual([{ kind: 'blurText' }, { kind: 'press', point: { x: 300, y: 630 } }]);
  });

  it('two quick taps press twice and never toggle zoom; a press never pairs with a canvas tap', () => {
    const d = onCard();
    d.tap(1, 300, 630, 0);
    d.wait(75);
    d.tap(2, 302, 630, 150);
    d.wait(5000);
    expect(d.kinds()).toEqual(['press', 'press']);
    d.take();
    // Canvas tap, then a card tap inside the double-tap window and distance: a press, no zoom.
    d.tap(3, 300, 590, 10_000);
    d.wait(10_075);
    d.tap(4, 300, 610, 10_150);
    d.wait(20_000);
    expect(d.kinds()).toEqual(['action', 'press']);
    d.take();
    // Card tap, then a canvas tap: the canvas tap selects; it does not pair into a zoom.
    d.tap(5, 300, 610, 30_000);
    d.wait(30_075);
    d.tap(6, 300, 590, 30_150);
    d.wait(40_000);
    expect(d.log).toEqual([
      { kind: 'press', point: { x: 300, y: 610 } },
      action('tap1', 'selection.selectAt', { x: 300, y: 590 }),
    ]);
  });

  it('a Scroll-mode drag that starts on the control scrolls and presses nothing', () => {
    const d = onCard({ mode: 'scroll' });
    d.down(1, 300, 630, 0);
    d.move(1, 300, 560, 20);
    d.move(1, 300, 480, 40);
    d.up(1, 60);
    d.wait(5000);
    expect(d.kinds()).toContain('claimCamera');
    expect(d.kinds()).not.toContain('press');
  });

  it('a Draw-mode drag from the control draws nothing and presses nothing', () => {
    const d = onCard({ mode: 'draw' });
    d.down(1, 300, 630, 0);
    d.move(1, 360, 630, 20);
    d.up(1, 40);
    d.wait(5000);
    expect(d.log).toEqual([{ kind: 'dragEnd', mode: 'nothing' }]);
  });

  it('a pen between down and fire, a long touch, a cancel, an owned tap and a relaxed touch press nothing', () => {
    const pen = onCard({ lastPenAt: 30 });
    pen.tap(1, 300, 630, 0);
    pen.wait(5000);
    expect(pen.log).toEqual([]);

    const long = onCard();
    long.tap(1, 300, 630, 0, CONFIG.longPressMs);
    long.wait(5000);
    expect(long.kinds()).not.toContain('press');

    const cancelled = onCard();
    cancelled.down(1, 300, 630, 0);
    cancelled.cancel(1, 40);
    cancelled.wait(5000);
    expect(cancelled.log).toEqual([]);

    const owned = onCard({ owned: new Set([1]) });
    owned.tap(1, 300, 630, 0);
    owned.wait(5000);
    expect(owned.log).toEqual([]);

    const relaxed = onCard();
    relaxed.env.relaxed = (id) => id === 1;
    relaxed.tap(1, 300, 630, 0);
    relaxed.wait(5000);
    expect(relaxed.log).toEqual([]);
  });

  it('a slower deliberate tap still presses the control up to the long-press time; off it, it is no tap', () => {
    const slow = onCard();
    slow.tap(1, 300, 630, 0, CONFIG.tapMaxDurationMs + 60);
    slow.wait(5000);
    expect(slow.log).toEqual([{ kind: 'press', point: { x: 300, y: 630 } }]);

    const latest = onCard();
    latest.tap(1, 300, 630, 0, CONFIG.longPressMs - 1);
    latest.wait(5000);
    expect(latest.kinds()).toEqual(['press']);

    const canvas = onCard();
    canvas.tap(1, 300, 590, 0, CONFIG.tapMaxDurationMs + 60);
    canvas.wait(5000);
    expect(canvas.log).toEqual([]);
  });

  it('without the controlAt hook a tap on the same spot selects as before', () => {
    const d = driver({ page: (p) => p.y < 500 });
    d.tap(1, 300, 630, 0);
    d.wait(5000);
    expect(d.log).toEqual([action('tap1', 'selection.selectAt', { x: 300, y: 630 })]);
  });
});

describe('pull past the last page to add a page (NEN-PULL-ADD)', () => {
  const ROOM = 100;
  /** One finger from y 600 up to `600 - rise` in ten steps 100 ms apart (the first 10 pt are slop). */
  function scroll(d: Driver, rise: number, t = 0): number {
    d.down(1, 300, 600, t);
    d.move(1, 300, 590, t + 20);
    for (let i = 1; i <= 10; i += 1) d.move(1, 300, 590 - (rise * i) / 10, t + 20 + i * 100);
    return t + 1020;
  }
  /** Long enough past the last move for the pull to be ready. */
  const HELD = 300;
  const adds = (d: Driver): number => d.log.filter((e) => e.kind === 'pullAdd').length;
  const shown = (d: Driver): (number | null)[] =>
    d.log.flatMap((e) => (e.kind === 'pull' ? [e.progress] : []));

  it('a held pull past the distance adds one page, springs back and hides the sign', () => {
    const d = driver({ pullRoom: ROOM });
    const t = scroll(d, ROOM + 130);
    d.wait(t + HELD);
    expect(shown(d).at(-1)).toBe(1);
    d.take();
    d.up(1, t + HELD);
    expect(d.kinds()).toEqual(['release', 'dragEnd', 'pullAdd', 'pull']);
    expect(shown(d)).toEqual([null]);
    expect(d.timerAt).toBe(Number.POSITIVE_INFINITY);
  });

  it('the sign says ready by a timer, only after the finger has rested past the line', () => {
    const d = driver({ pullRoom: 0 });
    d.down(1, 300, 600, 0);
    d.move(1, 300, 590, 10);
    d.move(1, 300, 300, 60);
    expect(shown(d)).toEqual([0.95]);
    d.wait(259);
    expect(shown(d)).toEqual([0.95]);
    d.wait(260);
    expect(shown(d)).toEqual([0.95, 1]);
  });

  it('a lift before the rest is over adds nothing and leaves no timer', () => {
    const d = driver({ pullRoom: 0 });
    d.down(1, 300, 600, 0);
    d.move(1, 300, 590, 10);
    d.move(1, 300, 300, 60);
    d.up(1, 250);
    expect(adds(d)).toBe(0);
    expect(d.timerAt).toBe(Number.POSITIVE_INFINITY);
    d.wait(5000);
    expect(shown(d).at(-1)).toBeNull();
  });

  it('a short pull adds nothing', () => {
    const d = driver({ pullRoom: ROOM });
    d.up(1, scroll(d, ROOM + 90) + HELD);
    expect(adds(d)).toBe(0);
    expect(shown(d).at(-1)).toBeNull();
  });

  it('pulling back before the lift cancels', () => {
    const d = driver({ pullRoom: ROOM });
    const t = scroll(d, ROOM + 150);
    d.wait(t + HELD);
    d.move(1, 300, 590 - ROOM - 60, t + HELD + 100);
    d.up(1, t + 2000);
    expect(adds(d)).toBe(0);
  });

  it('nothing happens when the end was out of view as the scroll began', () => {
    const d = driver();
    d.up(1, scroll(d, 500) + HELD);
    expect(adds(d)).toBe(0);
    expect(shown(d)).toEqual([]);
  });

  it.each<[string, (d: Driver, t: number) => void]>([
    [
      'a pen down',
      (d, t) => {
        d.penDown(t);
      },
    ],
    [
      'a system cancel',
      (d, t) => {
        d.cancel(1, t);
      },
    ],
    [
      'a third finger',
      (d, t) => {
        d.down(2, 400, 500, t);
        d.down(3, 500, 500, t + 1);
      },
    ],
  ])('%s drops the pull', (_name, stop) => {
    const d = driver({ pullRoom: 0 });
    const t = scroll(d, 200);
    d.wait(t + HELD);
    stop(d, t + HELD + 10);
    for (const id of [1, 2, 3]) d.up(id, t + HELD + 20 + id);
    expect(adds(d)).toBe(0);
    expect(shown(d).at(-1)).toBeNull();
    expect(d.timerAt).toBe(Number.POSITIVE_INFINITY);
  });

  /** Two fingers 200 pt apart moving up by `rise`, ending `spread` pt further apart in all. */
  function twoFingers(d: Driver, rise: number, spread = 0): number {
    d.down(1, 300, 600, 0);
    d.down(2, 500, 600, 10);
    d.move(1, 300, 580, 30);
    d.move(2, 500, 580, 31);
    for (let i = 1; i <= 10; i += 1) {
      const out = (spread * i) / 20;
      d.move(1, 300 - out, 580 - (rise * i) / 10, 40 + i * 100);
      d.move(2, 500 + out, 580 - (rise * i) / 10, 41 + i * 100);
    }
    return 1100 + HELD;
  }

  it('two fingers in Draw mode pull too, adding one page however the fingers lift', () => {
    const d = driver({ mode: 'draw', page: () => false, pullRoom: 0 });
    const t = twoFingers(d, 200);
    d.up(1, t + 20);
    d.up(2, t + 40);
    expect(adds(d)).toBe(1);
  });

  it('a system cancel during a two-finger pan adds nothing', () => {
    const d = driver({ pullRoom: 0 });
    const t = twoFingers(d, 200);
    d.wait(t);
    expect(shown(d).at(-1)).toBe(1);
    d.cancel(1, t + 20);
    d.up(2, t + 40);
    expect(adds(d)).toBe(0);
    expect(shown(d).at(-1)).toBeNull();
  });

  it('fingers that drift a little apart, zooming slightly, still add', () => {
    const d = driver({ pullRoom: 0 });
    const t = twoFingers(d, 200, 16);
    d.up(1, t + 20);
    d.up(2, t + 40);
    expect(d.kinds()).toContain('zoom');
    expect(adds(d)).toBe(1);
  });

  it('fingers that drift far enough to zoom for real never add', () => {
    const d = driver({ pullRoom: 0 });
    const t = twoFingers(d, 200, 50);
    d.up(1, t + 20);
    d.up(2, t + 40);
    expect(adds(d)).toBe(0);
    expect(shown(d).at(-1)).toBeNull();
  });
});
