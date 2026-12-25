/**
 * The pure touch gesture recogniser (B12 item 3; ADR-0006 §3, J4, J5, J8, J11): `(state, input, config, env) →
 * (state, effects)` with zero DOM access. `installGestures` wraps it as the router's `GestureRecognizer` and turns the
 * non-router effects (actions, events, camera snaps) into `call` effects that run in order.
 *
 * One sequence runs from the first touch down to the last touch up. The fingers that land within the arrival window
 * (`multiFingerArrivalMs`, or `handoverMs` when a draw stroke hands its finger back) decide the tap kind; later fingers
 * only pan or pinch. Pen events, palm reclassification (`cancel`) and slop exceedance cancel pending taps, holds and
 * long-presses. Deadlines (the single-tap arrival window, long-press, hold repeat and the double-tap window) run first
 * on every input and on the router's `tick`, so a late timer never reorders them. A first finger whose tap another
 * layer owns (`RecognizerEnv.tapOwned`, B5's armed text-box handle) gets no draw claim, tap action, long-press or
 * double tap; it can still scroll, and further fingers still pan, pinch, tap and hold.
 */
import type { Point } from '@/lib/pure/geometry';
import type { GestureActionKey } from '@/model';
import type { GestureConfig, GestureContact, GestureEffect, GestureInput } from '../input/gesture';
import { minimalPanPinch, type PanPinchState } from '../input/minimalPanPinch';
import {
  movePull,
  pullProgress,
  pullReadyAt,
  settlePull,
  startingPull,
  zoomPull,
  type Pull,
} from './pull';

export type OneFingerMode = 'scroll' | 'draw' | 'nothing';

/** What the recogniser may ask its host (all reads; no side effects). */
export interface RecognizerEnv {
  oneFingerMode(): OneFingerMode;
  /** The action bound to a gesture key (`resolveGestureAction`), `null` when off or unregistered. */
  action(key: GestureActionKey): string | null;
  /** `hold.delayMs` from the synced gesture settings. */
  holdDelayMs(): number;
  /** The active tool is Text (a 1-finger tap inserts a text box). */
  textTool(): boolean;
  /** A canvas text box has focus. */
  textEditing(): boolean;
  /** The action is registered and enabled for a gesture. */
  enabled(actionId: string): boolean;
  /** No ink and no item under the client point (or no page there). */
  emptyAt(point: Point): boolean;
  /** An open page is under the client point. */
  pageAt(point: Point): boolean;
  /** Time of the last pen event (`-Infinity` before any). */
  lastPenAt(): number;
  /** The pen is down or still inside its lockout at `t`. */
  penBusy(t: number): boolean;
  /**
   * Another layer owned the touch `id`'s tap when it went down (`./tapOwners.ts`; B5's armed text-box handle places
   * the box on that tap's up, B5-fix ruling 3). Read at the touch's first down.
   */
  tapOwned(id: number): boolean;
  /**
   * Latest grazing-buffer release deadline (ms) among held touches that landed within `windowMs` of `sinceT`,
   * or `null` when none is held (HF4c rank 6 / HF4b review finding 6).
   */
  heldDeadlineWithin?(sinceT: number, windowMs: number): number | null;
  /** Touch `id` survived only under relaxed (outside-pen-window) limits: scroll/pan/pinch only (HF4d). */
  relaxed?(id: number): boolean;
  /** A canvas control (`data-nen-canvas-control`, HF7) is under the client point: a 1-finger tap presses it. */
  controlAt?(point: Point): boolean;
  /**
   * NEN-PULL-ADD: screen pt the camera can still scroll down, when the last page's end is in view and a pull may add
   * a page; else `null`.
   */
  pullRoom?(): number | null;
  /** The camera clamps at its limits instead of rubber banding (NEN-PULL-ADD). */
  reducedMotion?(): boolean;
}

/** The gesture an action came from; also the `GestureEvent.kind` the installer emits (J8 chips). */
export type GestureActionKind = 'tap1' | 'undo2' | 'redo3' | 'tap4' | 'longPress1';

export type RecognizerEffect =
  | Exclude<GestureEffect, { readonly kind: 'call' } | { readonly kind: 'invoke' }>
  /** Invoke `actionId` with `source: 'gesture'` and `ctx.point`, then emit the gesture event. */
  | {
      readonly kind: 'action';
      readonly gesture: GestureActionKind;
      readonly actionId: string;
      readonly point: Point;
      readonly detail?: Readonly<Record<string, number | string | boolean>>;
    }
  /** A 1-finger scroll started (`scroll1`). */
  | { readonly kind: 'scroll1' }
  /** The touches `ids` drive the camera since `since`; `join` adds them to the running claim. */
  | {
      readonly kind: 'claimed';
      readonly ids: readonly number[];
      readonly since: number;
      readonly join: boolean;
    }
  /** A 1-finger drag (scroll or no-op) completed. */
  | { readonly kind: 'dragEnd'; readonly mode: OneFingerMode }
  /** Empty-canvas double tap: fit width ↔ previous zoom around `point`. */
  | { readonly kind: 'toggleZoom'; readonly point: Point }
  /** A pinch ended; `fast` when the fingers were still closing faster than the momentum threshold. */
  | { readonly kind: 'pinchEnd'; readonly fast: boolean }
  /** Blur the focused canvas text box before the touch acts (ADR-0006 §7). */
  | { readonly kind: 'blurText' }
  /** NEN-PULL-ADD: the pull sign's progress changed (`null` hides it). */
  | { readonly kind: 'pull'; readonly progress: number | null }
  /** NEN-PULL-ADD: a pull was released past the threshold. */
  | { readonly kind: 'pullAdd' };

export interface RecognizerStep {
  readonly state: RecognizerState;
  readonly effects: readonly RecognizerEffect[];
}

interface Track {
  readonly id: number;
  readonly x0: number;
  readonly y0: number;
  readonly t0: number;
  readonly x: number;
  readonly y: number;
  readonly t: number;
}

interface Sample {
  readonly t: number;
  readonly x: number;
  readonly y: number;
}

interface DistanceSample {
  readonly t: number;
  readonly d: number;
}

interface PendingTap {
  readonly point: Point;
  readonly downT: number;
  readonly liftT: number;
  readonly fireAt: number;
}

interface LastTap {
  readonly point: Point;
  readonly liftT: number;
  readonly empty: boolean;
}

interface PendingMulti {
  readonly n: 2 | 3;
  readonly point: Point;
  readonly liftT: number;
  readonly deadline: number;
  readonly singleId: string | null;
  readonly doubleId: string;
}

interface Hold {
  readonly at: number;
  readonly n: 2 | 3;
  readonly actionId: string;
  readonly count: number;
}

export type RecognizerPhase =
  'idle' | 'one' | 'scroll' | 'drag' | 'multi' | 'panPinch' | 'holding' | 'done';

export interface RecognizerState {
  readonly phase: RecognizerPhase;
  /** The 1-finger mode of this sequence (`draw` off a page acts as `nothing`). */
  readonly mode: OneFingerMode;
  readonly tracks: readonly Track[];
  /** Every down position of the sequence (the tap point is their centroid). */
  readonly starts: readonly Point[];
  readonly firstT: number;
  readonly lastDownT: number;
  readonly arrivalMs: number;
  readonly maxFingers: number;
  readonly late: boolean;
  readonly moved: boolean;
  readonly cancelled: boolean;
  /** A hold fired in this sequence (its lift is no tap). */
  readonly held: boolean;
  /**
   * The first finger's tap belongs to another layer (`RecognizerEnv.tapOwned`): it gets no draw claim, tap action,
   * long-press or double tap. A second finger still starts a 2-finger gesture.
   */
  readonly owned: boolean;
  /** At least one member of this sequence survived only under relaxed limits: no taps, double taps or holds (HF4d). */
  readonly relaxed: boolean;
  readonly pan: PanPinchState | null;
  /** NEN-PULL-ADD: the pull of the running scroll or two-finger pan; `null` when it cannot add a page. */
  readonly pull: Pull | null;
  /** The sign progress last reported. */
  readonly pullShown: number | null;
  readonly scroll: readonly Sample[];
  readonly distances: readonly DistanceSample[];
  readonly longPressAt: number;
  readonly hold: Hold | null;
  readonly tap: PendingTap | null;
  readonly lastTap: LastTap | null;
  readonly multi: PendingMulti | null;
  /** The deadline the router's timer is set for (`Infinity`: none). */
  readonly timerAt: number;
}

type Draft = { -readonly [K in keyof RecognizerState]: RecognizerState[K] };

interface Ctx {
  readonly d: Draft;
  readonly config: GestureConfig;
  readonly env: RecognizerEnv;
  readonly effects: RecognizerEffect[];
}

const INITIAL: RecognizerState = Object.freeze({
  phase: 'idle',
  mode: 'scroll',
  tracks: [],
  starts: [],
  firstT: 0,
  lastDownT: 0,
  arrivalMs: 0,
  maxFingers: 0,
  late: false,
  moved: false,
  cancelled: false,
  held: false,
  owned: false,
  relaxed: false,
  pan: null,
  pull: null,
  pullShown: null,
  scroll: [],
  distances: [],
  longPressAt: Number.POSITIVE_INFINITY,
  hold: null,
  tap: null,
  lastTap: null,
  multi: null,
  timerAt: Number.POSITIVE_INFINITY,
});

export function initialRecognizerState(): RecognizerState {
  return INITIAL;
}

// --- helpers -------------------------------------------------------------------------------------------------------

function drift(k: Track): number {
  return Math.hypot(k.x - k.x0, k.y - k.y0);
}

/**
 * A 2-finger hold needs still fingers (T14d): neither their distance nor their midpoint has left where they landed by
 * more than `holdStillPt`. Anything further is a slow pinch or pan, long before it passes the pinch or pan slop.
 */
function creeping(tracks: readonly Track[], config: GestureConfig): boolean {
  const [a, b] = tracks;
  if (a === undefined || b === undefined) return false;
  const apart = Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(a.x0 - b.x0, a.y0 - b.y0);
  const midpoint = Math.hypot(a.x + b.x - a.x0 - b.x0, a.y + b.y - a.y0 - b.y0) / 2;
  return Math.max(Math.abs(apart), midpoint) > config.holdStillPt;
}

function centroid(points: readonly Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

function pairDistance(tracks: readonly Track[], pan: PanPinchState): number | null {
  const a = tracks.find((k) => k.id === pan.start[0]?.id);
  const b = tracks.find((k) => k.id === pan.start[1]?.id);
  if (a === undefined || b === undefined) return null;
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function within<T extends { readonly t: number }>(
  samples: readonly T[],
  t: number,
  ms: number,
): T[] {
  return samples.filter((s) => t - s.t <= ms);
}

/** A fling over the last `momentumWindowMs`, else a plain release (minimalPanPinch's rule). */
function fling(samples: readonly Sample[], t: number, config: GestureConfig): RecognizerEffect {
  const recent = within(samples, t, config.momentumWindowMs);
  const first = recent[0];
  const last = recent[recent.length - 1];
  if (first !== undefined && last !== undefined && last.t > first.t) {
    const dt = last.t - first.t;
    const vx = (last.x - first.x) / dt;
    const vy = (last.y - first.y) / dt;
    if (Math.hypot(vx, vy) > config.momentumMinVelocityPtPerMs) return { kind: 'momentum', vx, vy };
  }
  return { kind: 'release' };
}

/** The finger distance was still closing faster than the momentum threshold when the pinch ended. */
function closingFast(
  samples: readonly DistanceSample[],
  t: number,
  config: GestureConfig,
): boolean {
  const recent = within(samples, t, config.momentumWindowMs);
  const first = recent[0];
  const last = recent[recent.length - 1];
  if (first === undefined || last === undefined || last.t <= first.t) return false;
  return (first.d - last.d) / (last.t - first.t) > config.momentumMinVelocityPtPerMs;
}

function multiGesture(n: 2 | 3): 'undo2' | 'redo3' {
  return n === 2 ? 'undo2' : 'redo3';
}

/** minimalPanPinch's camera effects (it never emits `invoke` or `call`). */
function panEffects(effects: readonly GestureEffect[]): RecognizerEffect[] {
  const out: RecognizerEffect[] = [];
  for (const e of effects) if (e.kind !== 'invoke' && e.kind !== 'call') out.push(e);
  return out;
}

// --- pull to add (NEN-PULL-ADD) -------------------------------------------------------------------------------------

/** A scroll or two-finger pan is starting: note how far the note can still scroll. */
function startPull(x: Ctx, t: number): void {
  const room = x.d.owned || x.d.relaxed || x.d.cancelled ? null : (x.env.pullRoom?.() ?? null);
  x.d.pull = room === null ? null : startingPull(room, t, x.env.reducedMotion?.() === true);
}

/** Feeds the camera effects of one step into the pull; a real zoom makes this a pinch, which never adds. */
function trackPull(x: Ctx, effects: readonly RecognizerEffect[], t: number): void {
  for (const e of effects) {
    if (x.d.pull === null) return;
    if (e.kind === 'zoom') x.d.pull = zoomPull(x.d.pull, e.factor);
    else if (e.kind === 'pan') x.d.pull = movePull(x.d.pull, e.dx, e.dy, t);
  }
}

/** The fingers lifted: `true` adds the page (the camera then springs back instead of gliding). */
function liftPull(x: Ctx, t: number): boolean {
  const pull = x.d.pull;
  x.d.pull = null;
  if (pull === null || x.d.cancelled || x.d.relaxed) return false;
  return settlePull(pull, t).ready;
}

/** Drops the pull once nothing pans any more, and reports the sign when it changed. */
function reportPull(x: Ctx): void {
  const { d } = x;
  if ((d.phase !== 'scroll' && d.phase !== 'panPinch') || d.relaxed || d.cancelled) d.pull = null;
  const progress = d.pull === null ? null : pullProgress(d.pull);
  if (progress === d.pullShown) return;
  d.pullShown = progress;
  x.effects.push({ kind: 'pull', progress });
}

// --- deadlines -----------------------------------------------------------------------------------------------------

type Deadline = 'tap' | 'longPress' | 'hold' | 'multi' | 'pull';

function nextDeadline(d: Draft): { readonly at: number; readonly kind: Deadline } | null {
  let best: { at: number; kind: Deadline } | null = null;
  const consider = (at: number, kind: Deadline): void => {
    if (Number.isFinite(at) && (best === null || at < best.at)) best = { at, kind };
  };
  if (d.tap !== null) consider(d.tap.fireAt, 'tap');
  consider(d.longPressAt, 'longPress');
  // NEN-PULL-ADD: a finger held still sends no moves. The deadline goes with the pull, at every end of the gesture.
  if (d.pull !== null) consider(pullReadyAt(d.pull), 'pull');
  if (d.hold !== null) consider(d.hold.at, 'hold');
  // A double-tap window that closes while a sequence runs is settled when that sequence ends.
  if (d.multi !== null && d.tracks.length === 0) consider(d.multi.deadline, 'multi');
  return best;
}

/** Fires every deadline before `t` (or at `t` when not `strict`) in time order. */
function runDeadlines(x: Ctx, t: number, strict: boolean): void {
  for (let guard = 0; guard < 32; guard += 1) {
    const next = nextDeadline(x.d);
    if (next === null || (strict ? next.at >= t : next.at > t)) return;
    switch (next.kind) {
      case 'tap':
        fireTap(x, next.at, t);
        break;
      case 'longPress':
        fireLongPress(x, next.at);
        break;
      case 'hold':
        fireHold(x, t);
        break;
      case 'multi':
        flushMulti(x);
        break;
      case 'pull':
        if (x.d.pull !== null) x.d.pull = settlePull(x.d.pull, next.at);
        break;
    }
  }
}

function flushMulti(x: Ctx): void {
  const m = x.d.multi;
  if (m === null) return;
  x.d.multi = null;
  if (m.singleId !== null)
    x.effects.push({
      kind: 'action',
      gesture: multiGesture(m.n),
      actionId: m.singleId,
      point: m.point,
    });
}

/**
 * The 1-finger tap after its arrival window (J11): on a canvas control it presses the control (HF7), else Text
 * inserts, else select; empty-canvas double tap zooms.
 */
function fireTap(x: Ctx, at: number, now: number = at): void {
  const { d, env, config } = x;
  const tap = d.tap;
  if (tap === null || d.relaxed) {
    d.tap = null;
    return;
  }
  // HF4c rank 6 (fix round 1 findings 5 & 14): defer `tap1` only for held touches that landed before
  // finger 1's lift (bounded by `multiFingerArrivalMs`), and keep waiting while that touch is still held
  // up to one extra `grazingMs` past its deadline so timer order cannot split a staggered 2-finger tap.
  const heldUntil =
    env.heldDeadlineWithin?.(
      tap.downT,
      Math.min(config.multiFingerArrivalMs, tap.liftT - tap.downT),
    ) ?? null;
  if (heldUntil !== null && now <= heldUntil + config.grazingMs) {
    d.tap = { ...tap, fireAt: Math.max(now, heldUntil) + 1 };
    return;
  }
  d.tap = null;
  // A pen event between the touch-down and now marks the touch as the writing hand landing (ADR-0006 §2).
  const pen = env.lastPenAt();
  if (pen >= tap.downT && pen <= at) return;
  flushMulti(x);
  // HF7: the router prevents every touchstart in the viewport, so a button inside it gets no platform click from a
  // finger; the tap presses it instead. A press never pairs into a double tap.
  if (env.controlAt?.(tap.point) === true) {
    d.lastTap = null;
    if (env.textEditing()) x.effects.push({ kind: 'blurText' });
    x.effects.push({ kind: 'press', point: tap.point });
    return;
  }
  const empty = env.emptyAt(tap.point);
  const text = env.textTool();
  const prev = d.lastTap;
  if (
    prev !== null &&
    empty &&
    prev.empty &&
    !text &&
    env.oneFingerMode() !== 'draw' &&
    tap.downT - prev.liftT <= config.doubleTapWindowMs &&
    Math.hypot(tap.point.x - prev.point.x, tap.point.y - prev.point.y) <= config.doubleTapDistancePt
  ) {
    d.lastTap = null;
    x.effects.push({ kind: 'toggleZoom', point: tap.point });
    return;
  }
  d.lastTap = { point: tap.point, liftT: tap.liftT, empty };
  if (env.textEditing()) x.effects.push({ kind: 'blurText' });
  x.effects.push({
    kind: 'action',
    gesture: 'tap1',
    actionId: text ? 'text.insertAt' : 'selection.selectAt',
    point: tap.point,
  });
}

function fireLongPress(x: Ctx, at: number): void {
  const { d, env } = x;
  d.longPressAt = Number.POSITIVE_INFINITY;
  const k = d.tracks[0];
  if (d.phase !== 'one' || k === undefined || d.relaxed || env.penBusy(at)) return;
  const actionId = env.action('touch.longPress1');
  if (actionId === null) return;
  flushMulti(x);
  if (env.textEditing()) x.effects.push({ kind: 'blurText' });
  x.effects.push({ kind: 'action', gesture: 'longPress1', actionId, point: { x: k.x, y: k.y } });
  d.phase = 'done';
  // A gesture between two taps breaks the double tap (B12-fix ruling 3).
  d.lastTap = null;
}

/** 2/3-finger hold (HIST-1): the first step after `hold.delayMs`, then one every `holdRepeatMs` while enabled. */
function fireHold(x: Ctx, t: number): void {
  const { d, env, config } = x;
  const h = d.hold;
  if (h === null) return;
  if (d.relaxed) {
    d.hold = null;
    return;
  }
  if (d.phase === 'multi') {
    flushMulti(x);
    d.pan = null;
    d.phase = 'holding';
    d.held = true;
  }
  if (d.phase !== 'holding') {
    d.hold = null;
    return;
  }
  const point = centroid(d.starts);
  if (!env.enabled(h.actionId)) {
    // Recognised but nothing to repeat: the first step still reports the gesture, then the hold stops.
    if (h.count === 0)
      x.effects.push({
        kind: 'action',
        gesture: multiGesture(h.n),
        actionId: h.actionId,
        point,
        detail: { hold: true, count: 0 },
      });
    d.hold = null;
    return;
  }
  const count = h.count + 1;
  x.effects.push({
    kind: 'action',
    gesture: multiGesture(h.n),
    actionId: h.actionId,
    point,
    detail: { hold: true, count },
  });
  // Counted from now, so a late timer never bursts several steps at once.
  d.hold = { ...h, count, at: t + config.holdRepeatMs };
}

// --- inputs --------------------------------------------------------------------------------------------------------

function beginSequence(x: Ctx, contacts: readonly GestureContact[], t: number): void {
  const { d, env, config } = x;
  let firstT = t;
  for (const c of contacts) firstT = Math.min(firstT, c.t);
  d.phase = 'idle';
  d.mode = env.oneFingerMode();
  d.tracks = [];
  d.starts = [];
  d.firstT = firstT;
  d.lastDownT = t;
  // A first finger handed back by a draw stroke (ADR-0006 §2 rule 8) gets the handover window.
  d.arrivalMs = contacts.length > 1 ? config.handoverMs : config.multiFingerArrivalMs;
  d.maxFingers = 0;
  d.late = false;
  d.moved = false;
  d.cancelled = false;
  d.held = false;
  d.owned = false;
  d.relaxed = false;
  d.pan = null;
  d.scroll = [];
  d.distances = [];
  d.longPressAt = Number.POSITIVE_INFINITY;
  d.hold = null;
  // A new touch inside a single tap's arrival window cancels that tap.
  d.tap = null;
}

function addTrack(d: Draft, c: GestureContact): Track {
  const k: Track = { id: c.id, x0: c.x, y0: c.y, t0: c.t, x: c.x, y: c.y, t: c.t };
  d.tracks = [...d.tracks, k];
  d.starts = [...d.starts, { x: c.x, y: c.y }];
  return k;
}

function onPenDown(x: Ctx): void {
  const { d } = x;
  // Pen-down ends touch gestures (ADR-0006 §1): a driven camera is released without a fling.
  if (d.phase === 'scroll' || d.phase === 'panPinch') x.effects.push({ kind: 'release' });
  // A finished 2/3-finger tap was deliberate: it still fires; everything pending on a live touch is dropped.
  flushMulti(x);
  d.tap = null;
  d.lastTap = null;
  d.longPressAt = Number.POSITIVE_INFINITY;
  d.hold = null;
  d.pan = null;
  d.cancelled = true;
  d.phase = d.tracks.length > 0 ? 'done' : 'idle';
}

function noteRelaxed(x: Ctx, ids: readonly number[]): void {
  if (x.d.relaxed) return;
  if (ids.some((id) => x.env.relaxed?.(id) === true)) {
    x.d.relaxed = true;
    x.d.longPressAt = Number.POSITIVE_INFINITY;
    x.d.hold = null;
    x.d.tap = null;
    x.d.lastTap = null;
    if (x.d.phase === 'holding') x.d.phase = 'done';
  }
}

function onDown(x: Ctx, input: Extract<GestureInput, { kind: 'down' }>): void {
  const { d, env, config } = x;
  const { t } = input;
  // Tracks the router no longer lists (claimed by a tool, reclassified) are gone.
  d.tracks = d.tracks.filter((k) => input.contacts.some((c) => c.id === k.id));
  const pendingTap =
    d.tracks.length === 0 &&
    d.tap !== null &&
    t >= d.tap.downT &&
    t <= d.tap.liftT &&
    t - d.tap.downT <= config.multiFingerArrivalMs
      ? d.tap
      : null;
  if (d.tracks.length === 0) beginSequence(x, input.contacts, t);
  // The new touch, and any first finger a draw stroke handed back, join the sequence.
  for (const c of input.contacts) if (!d.tracks.some((k) => k.id === c.id)) addTrack(d, c);
  noteRelaxed(
    x,
    d.tracks.map((c) => c.id),
  );
  d.lastDownT = t;
  const n = d.tracks.length;
  const k = d.tracks.find((c) => c.id === input.id);
  if (k === undefined) return;

  if (n === 1 && pendingTap !== null) {
    // HF4c rank 6: finger 1 lifted while finger 2 was still in the grazing buffer (51–75 ms stagger);
    // join finger 1's deferred tap as a 2-finger chord so lifting finger 2 fires `undo2`.
    d.firstT = pendingTap.downT;
    d.starts = [pendingTap.point, { x: k.x, y: k.y }];
    d.maxFingers = 2;
    d.lastTap = null;
    d.phase = 'multi';
    return;
  }

  if (n === 1) {
    d.maxFingers = 1;
    const point = { x: k.x, y: k.y };
    // A tap another layer owns (B5 places an armed text box on its up) stays that layer's: no claim, no long-press.
    d.owned = env.tapOwned(k.id);
    if (d.mode === 'draw') {
      if (!d.owned && env.pageAt(point)) {
        flushMulti(x);
        if (env.textEditing()) x.effects.push({ kind: 'blurText' });
        x.effects.push({ kind: 'claimTool', id: k.id });
        d.tracks = [];
        d.starts = [];
        d.phase = 'idle';
        return;
      }
      d.mode = 'nothing';
    }
    d.phase = 'one';
    d.longPressAt =
      !d.owned && !d.relaxed && env.action('touch.longPress1') !== null
        ? t + config.longPressMs
        : Number.POSITIVE_INFINITY;
    return;
  }

  switch (d.phase) {
    case 'done':
      return;
    case 'scroll':
      joinScroll(x, k, t, n);
      return;
    case 'panPinch': {
      // A third finger belongs to iPadOS: end the pan (with its fling) and wait for every finger to lift.
      if (d.pan !== null) {
        const r = minimalPanPinch.step(
          d.pan,
          { kind: 'down', id: k.id, t, contacts: d.tracks },
          config,
        );
        x.effects.push(...panEffects(r.effects));
      }
      d.pan = null;
      d.phase = 'done';
      return;
    }
    case 'holding':
      d.hold = null;
      d.phase = 'done';
      return;
    case 'idle':
    case 'one':
    case 'drag':
    case 'multi':
      enterMulti(x, t, n);
      return;
  }
}

/** A second finger joins a running 1-finger scroll: the pan continues as a 2-finger pan and pinch (no jump). */
function joinScroll(x: Ctx, k: Track, t: number, n: number): void {
  const { d } = x;
  const [a, b] = d.tracks;
  if (n !== 2 || a === undefined || b === undefined) {
    x.effects.push({ kind: 'release' });
    d.phase = 'done';
    return;
  }
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  d.pan = {
    phase: 'active',
    start: [
      { id: a.id, x: a.x, y: a.y, t },
      { id: b.id, x: b.x, y: b.y, t },
    ],
    lastCx: cx,
    lastCy: cy,
    lastDist: Math.hypot(a.x - b.x, a.y - b.y),
    zooming: false,
    pinchSteps: 0,
    samples: [{ t, x: cx, y: cy, d: Math.hypot(a.x - b.x, a.y - b.y), pair: [a, b] }],
  };
  d.phase = 'panPinch';
  d.distances = [{ t, d: d.pan.lastDist }];
  x.effects.push({ kind: 'claimed', ids: [k.id], since: k.t0, join: true });
}

function enterMulti(x: Ctx, t: number, n: number): void {
  const { d, env, config } = x;
  d.longPressAt = Number.POSITIVE_INFINITY;
  // A gesture between two taps breaks the double tap (B12-fix ruling 3).
  d.lastTap = null;
  if (t - d.firstT > d.arrivalMs) d.late = true;
  if (!d.late) d.maxFingers = Math.max(d.maxFingers, n);
  if (n >= 5 || (n >= 3 && (d.late || env.textEditing()))) {
    // Three or more late fingers, or any three while a text box is edited, belong to iPadOS (ADR-0006 §3).
    d.pan = null;
    d.hold = null;
    d.phase = 'done';
    return;
  }
  if (d.late || d.moved) flushMulti(x);
  d.pan =
    n === 2
      ? minimalPanPinch.step(
          minimalPanPinch.initial(),
          { kind: 'down', id: d.tracks[1]?.id ?? 0, t, contacts: d.tracks },
          config,
        ).state
      : null;
  d.hold = null;
  if ((n === 2 || n === 3) && !d.late && !d.moved && !d.relaxed) {
    const actionId = env.action(n === 2 ? 'touch.hold2' : 'touch.hold3');
    if (actionId !== null) d.hold = { at: t + env.holdDelayMs(), n, actionId, count: 0 };
  }
  d.phase = 'multi';
}

function onMove(x: Ctx, input: Extract<GestureInput, { kind: 'move' }>): void {
  const { d, config } = x;
  const { t } = input;
  const before = d.tracks;
  d.tracks = before.map((k) => {
    const c = input.contacts.find((o) => o.id === k.id);
    return c === undefined ? k : { ...k, x: c.x, y: c.y, t: c.t };
  });
  noteRelaxed(
    x,
    d.tracks.map((c) => c.id),
  );
  switch (d.phase) {
    case 'one':
      moveOne(x, t);
      return;
    case 'scroll': {
      const k = d.tracks[0];
      const p = before[0];
      if (k === undefined || p === undefined) return;
      if (k.x !== p.x || k.y !== p.y) {
        const pan = { kind: 'pan', dx: k.x - p.x, dy: k.y - p.y } as const;
        x.effects.push(pan);
        trackPull(x, [pan], t);
      }
      d.scroll = within([...d.scroll, { t, x: k.x, y: k.y }], t, config.momentumWindowMs);
      return;
    }
    case 'multi':
      moveMulti(x, t);
      return;
    case 'panPinch': {
      if (d.pan === null) return;
      const r = minimalPanPinch.step(d.pan, { kind: 'move', t, contacts: d.tracks }, config);
      d.pan = r.state;
      const effects = panEffects(r.effects);
      x.effects.push(...effects);
      trackPull(x, effects, t);
      noteDistance(d, t, config);
      return;
    }
    case 'holding':
      if (
        d.tracks.some((k) => drift(k) > config.tapSlopPt) ||
        (d.hold?.n === 2 && creeping(d.tracks, config))
      ) {
        d.hold = null;
        d.phase = 'done';
      }
      return;
    case 'idle':
    case 'drag':
    case 'done':
      return;
  }
}

function moveOne(x: Ctx, t: number): void {
  const { d, config } = x;
  const k = d.tracks[0];
  if (k === undefined) return;
  const far = drift(k);
  if (far >= config.longPressDriftPt) d.longPressAt = Number.POSITIVE_INFINITY;
  if (far > config.tapSlopPt) d.moved = true;
  if (d.mode === 'scroll') {
    if (far <= config.panSlopPt) return;
    // The scroll starts from here (no jump by the slop distance); a focused text box blurs first (ADR-0006 §3),
    // except under an owned finger: blurring would end B5's edit and drop the handle armed for the tap that follows.
    flushMulti(x);
    d.longPressAt = Number.POSITIVE_INFINITY;
    d.phase = 'scroll';
    d.lastTap = null;
    d.scroll = [{ t, x: k.x, y: k.y }];
    startPull(x, t);
    if (!d.owned && x.env.textEditing()) x.effects.push({ kind: 'blurText' });
    x.effects.push(
      { kind: 'claimCamera', ids: [k.id] },
      { kind: 'claimed', ids: [k.id], since: k.t0, join: false },
      { kind: 'scroll1' },
    );
    return;
  }
  if (d.moved) {
    flushMulti(x);
    d.phase = 'drag';
    d.lastTap = null;
  }
}

function moveMulti(x: Ctx, t: number): void {
  const { d, config } = x;
  if (d.tracks.some((k) => drift(k) > config.tapSlopPt)) {
    if (!d.moved) flushMulti(x);
    d.moved = true;
    d.hold = null;
  }
  // Drops the hold only: the fingers are still a tap, and the pan or pinch starts at its own slop.
  if (d.hold?.n === 2 && creeping(d.tracks, config)) d.hold = null;
  if (d.pan === null) return;
  const r = minimalPanPinch.step(d.pan, { kind: 'move', t, contacts: d.tracks }, config);
  d.pan = r.state;
  if (r.state.phase !== 'active') return;
  if (!d.moved) flushMulti(x);
  d.moved = true;
  d.hold = null;
  d.phase = 'panPinch';
  startPull(x, t);
  const ids = r.state.start.map((s) => s.id);
  let since = t;
  for (const k of d.tracks) if (ids.includes(k.id)) since = Math.min(since, k.t0);
  // `claimed` right after `claimCamera`, before any pan or zoom, so a rollback target is the pre-gesture camera.
  x.effects.push(...panEffects(r.effects), { kind: 'claimed', ids, since, join: false });
  d.distances = [];
  noteDistance(d, t, config);
}

function noteDistance(d: Draft, t: number, config: GestureConfig): void {
  if (d.pan === null) return;
  const dist = pairDistance(d.tracks, d.pan);
  if (dist === null) return;
  d.distances = within([...d.distances, { t, d: dist }], t, config.momentumWindowMs);
}

function onLift(x: Ctx, input: Extract<GestureInput, { kind: 'up' | 'cancel' }>): void {
  const { d, config } = x;
  const { t } = input;
  const k = d.tracks.find((c) => c.id === input.id);
  if (k === undefined) {
    if (input.contacts.length === 0 && d.tracks.length === 0) endSequence(x, t);
    return;
  }
  d.tracks = d.tracks.filter((c) => c.id !== input.id);
  const cancel = input.kind === 'cancel';
  if (cancel) {
    // A palm reclassification or system cancel: nothing pending on this sequence may fire (E3), and no later tap pairs
    // with an earlier one across it (B12-fix ruling 3).
    d.cancelled = true;
    d.longPressAt = Number.POSITIVE_INFINITY;
    d.hold = null;
    d.lastTap = null;
  }
  const remaining = d.tracks.length;
  switch (d.phase) {
    case 'one':
      d.longPressAt = Number.POSITIVE_INFINITY;
      if (d.owned || d.relaxed) {
        // The owner took this tap, or the touch is relaxed: no action, and no later tap pairs as a double tap.
        d.lastTap = null;
        break;
      }
      if (
        !cancel &&
        !d.moved &&
        drift(k) <= config.tapSlopPt &&
        (t - k.t0 <= config.tapMaxDurationMs ||
          // HF7: a slower deliberate tap still presses a canvas control, up to the long-press time (as a pen tap does).
          (t - k.t0 < config.longPressMs && x.env.controlAt?.({ x: k.x0, y: k.y0 }) === true))
      ) {
        const heldUntil =
          x.env.heldDeadlineWithin?.(k.t0, Math.min(config.multiFingerArrivalMs, t - k.t0)) ?? null;
        const fireAt =
          heldUntil !== null
            ? Math.max(k.t0 + config.multiFingerArrivalMs, heldUntil + 1)
            : k.t0 + config.multiFingerArrivalMs;
        d.tap = { point: { x: k.x0, y: k.y0 }, downT: k.t0, liftT: t, fireAt };
        if (fireAt <= t) fireTap(x, t);
      } else {
        // A touch that ends as no tap (held past tapMaxDurationMs) breaks the double tap too (B12-fix ruling 3).
        d.lastTap = null;
      }
      break;
    case 'scroll':
      if (cancel) x.effects.push({ kind: 'release' });
      else {
        const release = fling(d.scroll, t, config);
        const add = liftPull(x, t);
        x.effects.push(add ? { kind: 'release' } : release, { kind: 'dragEnd', mode: d.mode });
        if (add) x.effects.push({ kind: 'pullAdd' });
      }
      d.phase = 'done';
      break;
    case 'drag':
      if (!cancel) x.effects.push({ kind: 'dragEnd', mode: d.mode });
      d.phase = 'done';
      break;
    case 'multi':
      d.hold = null;
      if (d.pan?.start.some((s) => s.id === k.id) === true) d.pan = null;
      if (
        remaining === 0 &&
        !d.cancelled &&
        !d.late &&
        !d.moved &&
        !d.held &&
        !d.relaxed &&
        t - d.lastDownT <= config.tapMaxDurationMs &&
        d.maxFingers >= 2 &&
        d.maxFingers <= 4
      )
        fireMultiTap(x, t);
      break;
    case 'panPinch': {
      const pan = d.pan;
      if (pan !== null) {
        const r = minimalPanPinch.step(
          pan,
          { kind: input.kind, id: k.id, t, contacts: d.tracks },
          config,
        );
        const effects = panEffects(r.effects);
        if (r.state.phase === 'active') {
          x.effects.push(...effects);
          d.pan = r.state;
        } else {
          const add = liftPull(x, t);
          if (add) x.effects.push({ kind: 'release' }, { kind: 'pullAdd' });
          else x.effects.push(...effects);
          if (!cancel && pan.zooming)
            x.effects.push({ kind: 'pinchEnd', fast: closingFast(d.distances, t, config) });
          d.pan = null;
          d.phase = 'done';
        }
      }
      break;
    }
    case 'holding':
      d.hold = null;
      d.phase = 'done';
      break;
    case 'idle':
    case 'done':
      break;
  }
  if (remaining === 0) endSequence(x, t);
}

function fireMultiTap(x: Ctx, t: number): void {
  const { d, env, config } = x;
  if (d.relaxed) return;
  const n = d.maxFingers;
  const point = centroid(d.starts);
  if (n === 4) {
    flushMulti(x);
    const actionId = env.action('touch.tap4');
    if (actionId !== null) x.effects.push({ kind: 'action', gesture: 'tap4', actionId, point });
    return;
  }
  if (n !== 2 && n !== 3) return;
  const m = d.multi;
  if (m !== null && m.n === n && d.firstT - m.liftT <= config.doubleTapWindowMs) {
    d.multi = null;
    x.effects.push({
      kind: 'action',
      gesture: multiGesture(n),
      actionId: m.doubleId,
      point,
      detail: { double: true },
    });
    return;
  }
  flushMulti(x);
  const singleId = env.action(n === 2 ? 'touch.tap2' : 'touch.tap3');
  const doubleId = env.action(n === 2 ? 'touch.doubleTap2' : 'touch.doubleTap3');
  if (doubleId === null) {
    if (singleId !== null)
      x.effects.push({ kind: 'action', gesture: multiGesture(n), actionId: singleId, point });
    return;
  }
  d.multi = {
    n,
    point,
    liftT: t,
    deadline: t + config.doubleTapWindowMs,
    singleId,
    doubleId,
  };
}

function endSequence(x: Ctx, t: number): void {
  const { d } = x;
  d.tracks = [];
  d.phase = 'idle';
  d.longPressAt = Number.POSITIVE_INFINITY;
  d.hold = null;
  d.pan = null;
  d.scroll = [];
  d.distances = [];
  if (d.multi !== null && d.multi.deadline <= t) flushMulti(x);
}

// --- entry points --------------------------------------------------------------------------------------------------

function context(state: RecognizerState, config: GestureConfig, env: RecognizerEnv): Ctx {
  return { d: { ...state }, config, env, effects: [] };
}

function finish(x: Ctx): RecognizerStep {
  reportPull(x);
  const next = nextDeadline(x.d)?.at ?? Number.POSITIVE_INFINITY;
  if (next !== x.d.timerAt) {
    x.effects.push({ kind: 'timer', at: next });
    x.d.timerAt = next;
  }
  return { state: x.d, effects: x.effects };
}

/** One router input. Deadlines strictly before the input fire first. */
export function stepRecognizer(
  state: RecognizerState,
  input: GestureInput,
  config: GestureConfig,
  env: RecognizerEnv,
): RecognizerStep {
  const x = context(state, config, env);
  runDeadlines(x, input.t, true);
  switch (input.kind) {
    case 'penDown':
      onPenDown(x);
      break;
    case 'down':
      onDown(x, input);
      break;
    case 'move':
      onMove(x, input);
      break;
    case 'up':
    case 'cancel':
      onLift(x, input);
      break;
  }
  return finish(x);
}

/** The router's timer fired at `t`: deadlines up to and including `t` run. */
export function tickRecognizer(
  state: RecognizerState,
  t: number,
  config: GestureConfig,
  env: RecognizerEnv,
): RecognizerStep {
  const x = context(state, config, env);
  x.d.timerAt = Number.POSITIVE_INFINITY;
  runDeadlines(x, t, false);
  return finish(x);
}
