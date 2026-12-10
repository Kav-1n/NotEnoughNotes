/**
 * The palm shield (B12 item 2; ADR-0006 §1–§2, invariants `E2`–`E4`). It sees every pointer event before the router
 * routes it and decides per touch: `pass`, `hold` (the grazing buffer) or `reject` (palm). The eight rules:
 *
 * 1. **Contact size & pen window** — `max(width, height) > contactSizePt` on down is palm; on move,
 *    `> contactSizePt + palmGrowthMarginPt` (12 pt) within `palmGrowthWindowMs` (150 ms) of down or
 *    `> contactSizePt + palmLateMarginPt` (21 pt) later is palm. Late reclassifications roll back the camera only
 *    while the claim is still young (`e.t - c.since < penArrivalMs`), ending older scrolls in place without a jump
 *    (HF4b). Outside the pen window (`penWindowMs` after `lastPenT`) in Scroll/Nothing mode, the cap relaxes to
 *    112/124/133 pt for camera scroll/pan/pinch only; relaxed touches never tap, hold or claim tools/interceptors
 *    (HF4d).
 * 2. **Pen lockout** — a touch that starts while the pen is down or hovering, or within `penLockoutMs` after the last
 *    pen event (lift, hover, hover-leave), is palm.
 * 3. **Grazing buffer** — a new touch is held for `grazingMs` from its own down. A touch that lands while a member of a
 *    held group is still down joins that group and moves its release to the end of its own window, so every member
 *    survives its own `grazingMs` and the group is released at once, their buffered events merged in timestamp order
 *    (`PalmHooks.releaseAll`), so no distance is lost. A touch that lands after every member lifted starts a new group;
 *    a group left empty stops its timer (B12-fix ruling 1).
 * 4. **Pen arrival** — a pen-down or hover makes every touch still down a palm; camera pan/zoom of a claim whose
 *    touches started less than `penArrivalMs` ago is rolled back (eased over `penArrivalRollbackEaseMs` after a hover,
 *    instant on pen-down so a live stroke never runs under a moving camera, instant under reduced motion). A held
 *    touch that already lifted loses its buffered tap and is reported, but is no palm on the glass (T14g).
 * 5–6. **`pointercancel`** (`cancelShortMs`, `cornerPt`) — the router's `endByCancel` applies them to every tool
 *    contact, 1-finger draw strokes included (`E2`). A touch cancelled while still held never reaches a tool, an
 *    interceptor or the recogniser: it leaves its group and is dropped at once (`PalmHooks.discard`), with no `palm`
 *    event (B12-fix ruling 2).
 * 7. **Safari-tab edge guard** — when not standalone, a touch within `edgeGuardPt` of the left or right window edge is
 *    palm (the router's B12 touch guard `preventDefault()`s its `touchstart`).
 * 8. **Draw-mode handover** — the router's B12 `handover` (the provisional stroke or claim is cancelled with reason
 *    `palm`, both fingers start a 2-finger gesture).
 *
 * Reclassification goes through the router (`reclassifyAsPalm`: tool or claim cancel `palm`, token release once,
 * pending gestures cancelled), then the camera rolls back and `onPalm` reports it.
 *
 * Each accepted touch also records, at its raw down, whether another layer owned its tap then (`tapOwned`; B5's armed
 * text-box handle through `../gestures/tapOwners.ts`). The recogniser reads it at its first down, which for a held
 * touch comes after the raw up that let the owner go.
 *
 * Layers that read raw pointer events themselves (B5's armed text-box placement listens in the document's capture
 * phase) ask what the shield made of a touch through `touchVerdict` (`../gestures/touchVerdicts.ts`, T14h): `'palm'`
 * once it was reported as a palm for any reason since its down, `'relaxed'` when it survived only under the relaxed
 * limits, `'finger'` otherwise. The verdict outlives the touch's up until the next touch lands, because such a layer
 * sees the up before the shield does (or after it, when the router's window fallback routes an up off the viewport).
 */
import { scheduleClockTimer, type Clock, type TimerCancel } from '@/lib/clock';
import type { Unsubscribe } from '@/lib/emitter';
import type { Point } from '@/lib/pure/geometry';
import { INPUT_CONFIG } from '../input/config';
import type {
  GestureConfig,
  PalmContactEvent,
  PalmHooks,
  PalmShield,
  PalmVerdict,
} from '../input/gesture';
import type { CameraState } from '../types';

/** Why a touch became a palm (the `detail.reason` of the `palm` gesture event). */
export type PalmReason = 'size' | 'lockout' | 'pen' | 'edge';

/**
 * What the shield made of a touch since its down (T14h): `'palm'` once it was reported as a palm (any `PalmReason`,
 * the trailing rule, a chord cancel or `rejectRelaxed` included), `'relaxed'` when it survived only under the relaxed
 * limits outside the pen window (scroll, pan and pinch only, never a tap; HF4d), `'finger'` otherwise.
 */
export type TouchVerdict = 'palm' | 'relaxed' | 'finger';

export interface PalmCamera {
  state(): CameraState;
  restore(state: CameraState): void;
  readonly reducedMotion: boolean;
}

export interface PalmShieldDeps {
  /** Resolved thresholds (device overrides clamped). */
  config(): GestureConfig;
  /** Installed to the Home Screen (no Safari tab edge swipes). */
  standalone(): boolean;
  /** Window width in CSS px (0 when unknown: only the left edge is guarded). */
  viewportWidth(): number;
  /** Monotonic ms on the router's event clock. */
  now(): number;
  readonly clock: Clock;
  readonly camera: PalmCamera;
  onPalm(reason: PalmReason, pointerId: number): void;
  /**
   * Another layer takes the next one-finger tap (`../gestures/tapOwners.ts`; B5's armed text-box handle). Asked once
   * per accepted touch at its raw down, before the grazing buffer, and kept on the touch (`tapOwned`).
   */
  tapOwned?(): boolean;
  /** Current 1-finger mode (`'draw'` disables outside-pen-window relaxation; defaults to `'scroll'`, HF4d). */
  oneFingerMode?(): 'scroll' | 'draw' | 'nothing';
}

export interface PalmShieldControl extends PalmShield {
  /** The touches `ids` drive the camera since `since`; the camera state now is the rollback target. */
  noteCameraClaim(ids: readonly number[], since: number): void;
  /** More touches join the running camera claim (a second finger joins a 1-finger scroll). */
  extendCameraClaim(ids: readonly number[]): void;
  /** The last pen point (client px) and its time, `null` before any pen event. */
  lastPen(): { readonly point: Point; readonly t: number } | null;
  /** Time of the last pen event (`-Infinity` before any). */
  lastPenAt(): number;
  /** The pen is down, or its lockout still runs at `t`. */
  penBusy(t: number): boolean;
  /** A touch at client `x` falls in the Safari-tab edge band (rule 7). */
  edgeGuarded(clientX: number): boolean;
  /**
   * The touch `id`'s tap belonged to another layer when it went down (`PalmShieldDeps.tapOwned`). Readable while the
   * shield tracks the touch: from its down through a held touch's release, which covers the recogniser's first down.
   */
  tapOwned(id: number): boolean;
  /**
   * Latest grazing-buffer release deadline (ms) among held touches that landed within `windowMs` of `sinceT`,
   * or `null` when none is held (HF4c rank 6 / HF4b review finding 6).
   */
  heldDeadlineWithin(sinceT: number, windowMs: number): number | null;
  /** Touch `id` survived only under relaxed (outside-pen-window) limits: scroll/pan/pinch only (HF4d). */
  isRelaxed(id: number): boolean;
  /** A relaxed touch would have been claimed by an interceptor/tool: treat it as a `'size'` palm (HF4d). */
  rejectRelaxed(id: number): void;
  /**
   * What the shield made of touch `id` since its down (`TouchVerdict`), `null` for a touch it never saw (T14h). It is
   * readable from the down until the next touch lands after the up, so a layer that reads raw pointer events gets it
   * on its own up, before or after the shield's.
   */
  touchVerdict(id: number): TouchVerdict | null;
  /** Every contact ended without its events (blur, hidden page): forget them. */
  reset(): void;
  destroy(): void;
}

interface Touch {
  readonly id: number;
  readonly startT: number;
  state: 'held' | 'live';
  /** A held touch already lifted (its up waits in the router's buffer). */
  ended: boolean;
  /** Its tap belonged to another layer at the raw down (`PalmShieldDeps.tapOwned`). */
  readonly owned: boolean;
  /** Landed outside the pen window in Scroll/Nothing mode, so relaxed caps apply for its life (HF4d). */
  readonly outsideWindow: boolean;
  /** Exceeded strict `contactSizePt` limits at down or on move; may only scroll/pan/pinch (HF4d). */
  relaxed: boolean;
}

interface CameraClaim {
  readonly ids: Set<number>;
  readonly since: number;
  readonly before: CameraState;
}

/** A touch's verdict since its down; kept past its up until the next touch lands (T14h). */
interface Seen {
  verdict: TouchVerdict;
  ended: boolean;
}

/** Held touches released together (rule 3). */
interface Group {
  readonly ids: number[];
  /** The end of the newest member's window (monotonic ms): no member is released before its own `grazingMs`. */
  deadline: number;
  cancel: TimerCancel;
}

interface Ease {
  readonly from: CameraState;
  readonly to: CameraState;
  readonly start: number;
  readonly ms: number;
  cancel: TimerCancel | null;
}

/** Slider maximum used as the contact-size cap outside the pen window in Scroll/Nothing modes (HF4d). */
const RELAXED_CONTACT_SIZE_PT = INPUT_CONFIG.contactSizePt.max;

/** About one display frame; the ease restores the camera at most this often. */
const EASE_FRAME_MS = 16;

/**
 * A pen counted as down that sent nothing for this long lost its `pointerup` (capture lost off the canvas): it stops
 * locking touches out. A Pencil on the glass reports pressure and tilt changes many times a second, so a pen that is
 * really down never goes this quiet; the router's own pen-down lockout still guards the rare still pen.
 */
const PEN_STALE_MS = 2000;

function easeOutCubic(k: number): number {
  return 1 - (1 - k) ** 3;
}

function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

function between(from: CameraState, to: CameraState, k: number): CameraState {
  return {
    pageId: to.pageId,
    topPt: lerp(from.topPt, to.topPt, k),
    ...(to.xPt === undefined ? {} : { xPt: lerp(from.xPt ?? to.xPt, to.xPt, k) }),
    zoom: lerp(from.zoom, to.zoom, k),
    fitWidth: false,
  };
}

export function createPalmShield(deps: PalmShieldDeps): PalmShieldControl {
  let hooks: PalmHooks | null = null;
  let destroyed = false;
  const touches = new Map<number, Touch>();
  /** Touches already reclassified (their later moves stay rejected until they lift). */
  const palms = new Set<number>();
  /**
   * Every touch still down or still tracked in `touches`, and every touch that lifted since the last touch down, with
   * its verdict (T14h).
   */
  const seen = new Map<number, Seen>();
  const pens = new Set<number>();
  let lastPenT = Number.NEGATIVE_INFINITY;
  let lastPenPoint: Point | null = null;
  /** Latest monotonic event-clock sample and its wall time, so `reset()` never mixes clocks (HF4c). */
  let lastEventT = Number.NEGATIVE_INFINITY;
  let lastEventWallT = 0;

  function noteEventClock(eventT: number): void {
    const reanchorMs = deps.config().eventClockReanchorMs;
    if (eventT >= lastEventT || eventT < lastEventT - reanchorMs) {
      lastEventT = eventT;
      lastEventWallT = deps.now();
    }
  }

  function eventNow(): number {
    return Number.isFinite(lastEventT)
      ? lastEventT + Math.max(0, deps.now() - lastEventWallT)
      : deps.now();
  }
  /** Event time of the last down-time size reject, for cancelling simultaneous multi-touch chords (HF4c rank 3). */
  let lastSizeRejectT = Number.NEGATIVE_INFINITY;
  /** Every held group whose timer runs; a group whose members all lifted waits out its own deadline. */
  const groups = new Set<Group>();
  /** The newest group: a touch joins it while one of its members is still down. */
  let open: Group | null = null;
  let claim: CameraClaim | null = null;
  let ease: Ease | null = null;

  // --- camera rollback -------------------------------------------------------------------------------------------

  function finishEase(): void {
    const e = ease;
    if (e === null) return;
    ease = null;
    e.cancel?.();
    deps.camera.restore(e.to);
  }

  function easeFrame(): void {
    const e = ease;
    if (e === null || destroyed) return;
    e.cancel = null;
    const k = Math.min(1, (deps.now() - e.start) / e.ms);
    if (k >= 1) {
      finishEase();
      return;
    }
    deps.camera.restore(between(e.from, e.to, easeOutCubic(k)));
    e.cancel = scheduleClockTimer(deps.clock, EASE_FRAME_MS, easeFrame);
  }

  /** Restores the camera to where it was when `c` began (ADR-0006 §2 rule 4; `E3`). */
  function rollback(c: CameraClaim, eased: boolean): void {
    finishEase();
    const ms = deps.config().penArrivalRollbackEaseMs;
    const from = deps.camera.state();
    if (!eased || deps.camera.reducedMotion || ms <= 0 || from.pageId !== c.before.pageId) {
      if (hooks !== null) hooks.rollbackCamera(c.since);
      else deps.camera.restore(c.before);
      return;
    }
    ease = { from, to: c.before, start: deps.now(), ms, cancel: null };
    ease.cancel = scheduleClockTimer(deps.clock, EASE_FRAME_MS, easeFrame);
  }

  // --- grazing buffer --------------------------------------------------------------------------------------------

  function closeGroup(g: Group): void {
    g.cancel();
    groups.delete(g);
    if (open === g) open = null;
  }

  /** `id` leaves its group; a group left empty stops its timer. */
  function dropFromGroup(id: number): void {
    for (const g of groups) {
      const i = g.ids.indexOf(id);
      if (i < 0) continue;
      g.ids.splice(i, 1);
      if (g.ids.length === 0) closeGroup(g);
      return;
    }
  }

  function scheduleGroup(g: Group, cfg: GestureConfig): TimerCancel {
    // Intentionally subtracts handling time `deps.now()` (clamped to `[0, grazingMs]`): a touch handled L ms
    // after its event stamp waits `grazingMs - L` (or 0 once L >= grazingMs) so stalls never add another full
    // buffer on top, while stamps ahead of `performance.now()` never wait past `grazingMs` (HF4c finding 13).
    return scheduleClockTimer(
      deps.clock,
      Math.min(cfg.grazingMs, Math.max(0, g.deadline - deps.now())),
      () => {
        releaseGroup(g);
      },
    );
  }

  /** Holds the new touch `id` (down at `t`) in the open group, or in a new one. */
  function hold(id: number, t: number, cfg: GestureConfig): void {
    const deadline = t + cfg.grazingMs;
    const g = open;
    // Fingers that land together stay together, but a touch never rides on the window of touches that already lifted.
    if (g?.ids.some((member) => touches.get(member)?.ended === false) === true) {
      g.ids.push(id);
      if (deadline > g.deadline) {
        g.deadline = deadline;
        g.cancel();
        g.cancel = scheduleGroup(g, cfg);
      }
      return;
    }
    const fresh: Group = { ids: [id], deadline, cancel: () => undefined };
    fresh.cancel = scheduleGroup(fresh, cfg);
    groups.add(fresh);
    open = fresh;
  }

  /** Every member of the held group survived its window: all are let through at once, merged in timestamp order. */
  function releaseGroup(g: Group): void {
    groups.delete(g);
    if (open === g) open = null;
    if (destroyed) return;
    const out = g.ids.filter((id) => touches.get(id)?.state === 'held');
    for (const id of out) {
      const k = touches.get(id);
      if (k !== undefined) k.state = 'live';
    }
    const h = hooks;
    if (h !== null) {
      if (h.releaseAll !== undefined) h.releaseAll(out);
      else for (const id of out) h.release(id);
    }
    for (const id of out) if (touches.get(id)?.ended === true) touches.delete(id);
  }

  // --- verdicts --------------------------------------------------------------------------------------------------

  /** The pen is down at `t` (a pen whose `pointerup` never came is forgotten after `PEN_STALE_MS`). */
  function penDownAt(t: number): boolean {
    if (pens.size === 0) return false;
    if (t - lastPenT < PEN_STALE_MS) return true;
    pens.clear();
    return false;
  }

  /** Pen window (HF4d): open while a pen is down or within `penWindowMs` of the last pen event. */
  function inPenWindow(t: number, cfg: GestureConfig): boolean {
    return penDownAt(t) || t - lastPenT < cfg.penWindowMs;
  }

  /** Relaxed limits apply outside the pen window only when One finger is Scroll or Nothing (HF4d). */
  function canRelax(t: number, cfg: GestureConfig): boolean {
    return (deps.oneFingerMode?.() ?? 'scroll') !== 'draw' && !inPenWindow(t, cfg);
  }

  /** Rule 7: in a Safari tab, the left and right `edgeGuardPt` bands of the window belong to the system swipes. */
  function inEdgeBand(x: number, cfg: GestureConfig): boolean {
    if (deps.standalone()) return false;
    const width = deps.viewportWidth();
    const guard = cfg.edgeGuardPt;
    return x <= guard || (width > 0 && x >= width - guard);
  }

  function askTapOwned(): boolean {
    try {
      return deps.tapOwned?.() ?? false;
    } catch (error) {
      console.error('[engine] tap owner check failed', error);
      return false;
    }
  }

  /** Raises touch `id`'s verdict: `'palm'` wins over `'relaxed'`, which wins over `'finger'`. */
  function mark(id: number, verdict: TouchVerdict): void {
    const s = seen.get(id);
    if (s !== undefined && (verdict === 'palm' || s.verdict === 'finger')) s.verdict = verdict;
  }

  /** Reports touch `id` as a palm (every `onPalm` goes through here, so its verdict is `'palm'` from now on). */
  function report(reason: PalmReason, id: number): void {
    mark(id, 'palm');
    deps.onPalm(reason, id);
  }

  function reject(id: number, reason: PalmReason): PalmVerdict {
    palms.add(id);
    report(reason, id);
    return 'reject';
  }

  function forgetClaimId(id: number): void {
    if (claim === null) return;
    claim.ids.delete(id);
    if (claim.ids.size === 0) claim = null;
  }

  /**
   * The pen touched down or hovers (rule 4): every touch still down becomes a palm. A held touch that already lifted
   * is rejected too (its buffered tap is dropped and reported), but it is not a palm on the glass, so it never feeds
   * the trailing rule or outlives its up in `palms` (T14g, as HF4e item 17 did for the chord cancel).
   */
  function arrive(t: number, eased: boolean): void {
    if (touches.size === 0) return;
    const cfg = deps.config();
    const c = claim;
    let undo = false;
    const made: number[] = [];
    for (const k of [...touches.values()]) {
      touches.delete(k.id);
      if (!k.ended) palms.add(k.id);
      made.push(k.id);
      if (k.state === 'held') {
        dropFromGroup(k.id);
        hooks?.reject(k.id);
        continue;
      }
      if (c?.ids.has(k.id) === true && t - c.since < cfg.penArrivalMs) undo = true;
      hooks?.reclassifyAsPalm(k.id);
    }
    // Every touch of the claim was down, so the claim is over.
    claim = null;
    if (undo && c !== null) rollback(c, eased);
    for (const id of made) report('pen', id);
  }

  function seePen(e: PalmContactEvent): void {
    lastPenT = Math.max(lastPenT, e.t);
    lastPenPoint = e.client;
    switch (e.kind) {
      case 'down':
        pens.add(e.pointerId);
        // A stroke never starts under a moving camera.
        finishEase();
        arrive(e.t, false);
        return;
      case 'hover':
        if (pens.size === 0) arrive(e.t, true);
        return;
      case 'up':
      case 'cancel':
        pens.delete(e.pointerId);
        return;
      case 'move':
        return;
    }
  }

  function touchDown(e: PalmContactEvent, cfg: GestureConfig): PalmVerdict {
    const id = e.pointerId;
    touches.delete(id);
    palms.delete(id);
    dropFromGroup(id);
    forgetClaimId(id);
    // Touches that lifted before this one landed are forgotten once the shield is done with them (a held one may still
    // be dropped by a chord cancel or a pen arrival); this one starts over (a reused id included).
    for (const [other, s] of seen) if (s.ended && !touches.has(other)) seen.delete(other);
    seen.set(id, { verdict: 'finger', ended: false });
    if (inEdgeBand(e.client.x, cfg)) return reject(id, 'edge');
    if (penDownAt(e.t) || e.t - lastPenT < cfg.penLockoutMs) return reject(id, 'lockout');
    const outsideWindow = canRelax(e.t, cfg);
    const size = Math.max(e.width, e.height);
    const strictLimit = cfg.contactSizePt;
    const maxLimit = outsideWindow ? Math.max(strictLimit, RELAXED_CONTACT_SIZE_PT) : strictLimit;
    if (size > maxLimit) {
      // HF4c rank 3 (HF4b review finding 5, HF4c fix round 1 findings 3 & 9): a down-time size reject within
      // `multiFingerArrivalMs` of still-held touches cancels only those held touches (never live gestures) and
      // reports them via `onPalm`, so fewer-finger taps/scrolls never fire while an already-live pinch survives.
      lastSizeRejectT = e.t;
      const held = [...touches.values()].filter((k) => k.state === 'held');
      if (held.length > 0) {
        let oldest = Number.POSITIVE_INFINITY;
        for (const k of held) oldest = Math.min(oldest, k.startT);
        if (e.t - oldest <= cfg.multiFingerArrivalMs) {
          for (const k of held) {
            touches.delete(k.id);
            if (!k.ended) palms.add(k.id);
            dropFromGroup(k.id);
            if (hooks?.discard !== undefined) hooks.discard(k.id);
            else hooks?.reject(k.id);
            report('size', k.id);
          }
        }
      }
      return reject(id, 'size');
    }
    if (palms.size > 0 && e.t - lastSizeRejectT <= cfg.multiFingerArrivalMs) {
      // Chain the trailing suppression window so a second finger landing after a suppressed first finger
      // does not turn a heel-first pinch into a 1-finger scroll or stray stroke (HF4c finding 3).
      lastSizeRejectT = e.t;
      return reject(id, 'size');
    }
    const relaxed = outsideWindow && size > strictLimit;
    if (relaxed) mark(id, 'relaxed');
    // A new finger: a size rollback still easing is finished so it never fights a new pan.
    finishEase();
    // Asked now: the owner may let go on the raw up, before a held down reaches the recogniser (B5-fix ruling 3).
    const owned = askTapOwned();
    if (cfg.grazingMs <= 0) {
      touches.set(id, {
        id,
        startT: e.t,
        state: 'live',
        ended: false,
        owned,
        outsideWindow,
        relaxed,
      });
      return 'pass';
    }
    touches.set(id, {
      id,
      startT: e.t,
      state: 'held',
      ended: false,
      owned,
      outsideWindow,
      relaxed,
    });
    hold(id, e.t, cfg);
    return 'hold';
  }

  function touchMove(e: PalmContactEvent, cfg: GestureConfig): PalmVerdict {
    const id = e.pointerId;
    if (palms.has(id)) return 'reject';
    const k = touches.get(id);
    if (k === undefined) return 'pass';
    const early = e.t - k.startT <= cfg.palmGrowthWindowMs;
    const margin = early ? cfg.palmGrowthMarginPt : cfg.palmLateMarginPt;
    const strictLimit = cfg.contactSizePt + margin;
    const maxLimit = k.outsideWindow
      ? Math.max(strictLimit, RELAXED_CONTACT_SIZE_PT + margin)
      : strictLimit;
    const size = Math.max(e.width, e.height);
    if (size <= strictLimit) return 'pass';
    if (size <= maxLimit) {
      if (k.state !== 'live' || hooks?.isClaimed?.(id) !== true) {
        k.relaxed = true;
        mark(id, 'relaxed');
        return 'pass';
      }
      // A touch growing past strict limits while in a tool/interceptor claim is reclassified as a palm (HF4d).
    }
    // Palms that land small grow past finger size soon after down, or past the late cap as the hand settles (HF4b).
    touches.delete(id);
    if (k.state === 'held') {
      // The router turns the held contact into a palm on this verdict; its buffered events are dropped.
      dropFromGroup(id);
      return reject(id, 'size');
    }
    const c = claim?.ids.has(id) === true ? claim : null;
    if (c !== null) claim = null;
    // Reclassify first so the gesture releases the camera, then roll back what the touch did (E3) only while the
    // claim is still young (`e.t - c.since < penArrivalMs`, matching `arrive()`); older scrolls end where they are
    // without jumping back when a palm joins or settles late (HF4b R1).
    hooks?.reclassifyAsPalm(id);
    if (c !== null && e.t - c.since < cfg.penArrivalMs) rollback(c, true);
    return reject(id, 'size');
  }

  function touchEnd(e: PalmContactEvent): void {
    const id = e.pointerId;
    noteEnded(id);
    palms.delete(id);
    forgetClaimId(id);
    const k = touches.get(id);
    if (k === undefined) return;
    if (k.state === 'held') k.ended = true;
    else touches.delete(id);
  }

  /**
   * The system cancelled the touch: a held one is dropped with its buffer, never replayed, and is not a palm.
   * When it belonged to a multi-touch held group, the rest of the group is discarded too so a partial system
   * cancel never inverts a 3-finger tap into undo2 or a pinch into a 1-finger scroll (HF4c rank 5).
   */
  function touchCancel(e: PalmContactEvent): void {
    const id = e.pointerId;
    noteEnded(id);
    palms.delete(id);
    forgetClaimId(id);
    const k = touches.get(id);
    if (k === undefined) return;
    touches.delete(id);
    if (k.state !== 'held') return;
    let group: Group | null = null;
    for (const g of groups) {
      if (g.ids.includes(id)) {
        group = g;
        break;
      }
    }
    const toDiscard = group !== null ? [...group.ids] : [id];
    if (group !== null) closeGroup(group);
    const h = hooks;
    for (const memberId of toDiscard) {
      touches.delete(memberId);
      forgetClaimId(memberId);
      if (h === null) continue;
      if (h.discard !== undefined) h.discard(memberId);
      else h.reject(memberId);
    }
  }

  function cancelGroups(): void {
    for (const g of groups) g.cancel();
    groups.clear();
    open = null;
  }

  /** Touch `id` lifted or was cancelled: its verdict stays readable until the next touch lands. */
  function noteEnded(id: number): void {
    const s = seen.get(id);
    if (s !== undefined) s.ended = true;
  }

  function cancelTimers(): void {
    cancelGroups();
    ease?.cancel?.();
    ease = null;
  }

  return {
    see(e) {
      if (destroyed) return 'pass';
      noteEventClock(e.t);
      if (e.pointerType === 'pen') {
        seePen(e);
        return 'pass';
      }
      if (e.pointerType !== 'touch') return 'pass';
      const cfg = deps.config();
      switch (e.kind) {
        case 'down':
          return touchDown(e, cfg);
        case 'move':
          return touchMove(e, cfg);
        case 'up':
          touchEnd(e);
          return 'pass';
        case 'cancel':
          touchCancel(e);
          return 'pass';
        case 'hover':
          return 'pass';
      }
    },
    connect(next): Unsubscribe {
      hooks = next;
      return () => {
        if (hooks !== next) return;
        hooks = null;
        cancelTimers();
      };
    },
    noteCameraClaim(ids, since) {
      const live = ids.filter((id) => touches.get(id)?.ended === false);
      claim = live.length === 0 ? null : { ids: new Set(live), since, before: deps.camera.state() };
    },
    extendCameraClaim(ids) {
      if (claim === null) return;
      for (const id of ids) if (touches.get(id)?.ended === false) claim.ids.add(id);
    },
    lastPen() {
      return lastPenPoint === null ? null : { point: lastPenPoint, t: lastPenT };
    },
    lastPenAt() {
      return lastPenT;
    },
    penBusy(t) {
      return penDownAt(t) || t - lastPenT < deps.config().penLockoutMs;
    },
    edgeGuarded(x) {
      return !destroyed && inEdgeBand(x, deps.config());
    },
    tapOwned(id) {
      return touches.get(id)?.owned === true;
    },
    heldDeadlineWithin(sinceT, windowMs) {
      let latest: number | null = null;
      for (const g of groups) {
        for (const id of g.ids) {
          const k = touches.get(id);
          if (k?.state === 'held' && k.startT >= sinceT && k.startT - sinceT <= windowMs) {
            latest = latest === null ? g.deadline : Math.max(latest, g.deadline);
          }
        }
      }
      return latest;
    },
    isRelaxed(id) {
      return touches.get(id)?.relaxed === true;
    },
    rejectRelaxed(id) {
      const k = touches.get(id);
      touches.delete(id);
      forgetClaimId(id);
      if (k !== undefined && !k.ended) palms.add(id);
      report('size', id);
    },
    touchVerdict(id) {
      return seen.get(id)?.verdict ?? null;
    },
    reset() {
      cancelGroups();
      finishEase();
      touches.clear();
      palms.clear();
      // The contacts are over, but a layer may still read their verdicts until the next touch lands.
      for (const id of seen.keys()) noteEnded(id);
      claim = null;
      lastSizeRejectT = Number.NEGATIVE_INFINITY;
      if (pens.size > 0) {
        pens.clear();
        lastPenT = Math.max(lastPenT, eventNow());
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelTimers();
      hooks = null;
      touches.clear();
      palms.clear();
      seen.clear();
      pens.clear();
      claim = null;
      lastSizeRejectT = Number.NEGATIVE_INFINITY;
    },
  };
}
