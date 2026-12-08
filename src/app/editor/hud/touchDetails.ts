/**
 * Touch details for the INK-9 HUD and the Test Pad (B12 items 7 and 8; ADR-0006 §10): each canvas contact's claim,
 * size and timing, and the last recognised gesture. The router keeps no positions or sizes, so passive capture-phase
 * pointer listeners record them; the claim comes from the router's live contacts and the shield's `palm` events.
 * Only contacts the engine's router saw are listed (a tap on a toolbar button is not a canvas contact). A lifted
 * contact stays listed for `keepMs` so a quick tap can still be read. Creating a tracker has no side effects: it
 * listens only while it has a subscriber (a HUD or a Test Pad showing touch details), forgets everything when the
 * last one leaves, and publishes at most every `refreshMs` while contacts move.
 */
import type { Engine, GestureEvent } from '@/engine';
import { engineRuntime } from '@/engine/core/engine';
import { subscribeGestureEvents } from '@/engine/gestures/events';
import type { RouterContactInfo } from '@/engine/input/router';

/** How a contact was routed, as the HUD names it (`hud.claim*`). */
export type TouchClaim = 'palm' | 'pen' | 'draw' | 'scroll' | 'gesture' | 'ignored';

export type TouchPointerType = 'pen' | 'touch' | 'mouse';

export interface TouchDetail {
  readonly id: number;
  readonly type: TouchPointerType;
  readonly claim: TouchClaim;
  /** Last client position (CSS px). */
  readonly x: number;
  readonly y: number;
  /** Contact size: one CSS px is one pt on iPad. Mice and some styluses report 1 × 1. */
  readonly widthPt: number;
  readonly heightPt: number;
  /** Down to now, or down to lift once `ended`. */
  readonly durationMs: number;
  readonly ended: boolean;
}

export interface TouchDetailsSnapshot {
  /** In down order. */
  readonly contacts: readonly TouchDetail[];
  readonly lastGesture: GestureEvent | null;
}

/** A `useSyncExternalStore` source: its functions need no `this`. */
export interface TouchTracker {
  readonly snapshot: () => TouchDetailsSnapshot;
  /** The first subscriber starts the listeners; the last one to leave stops them and clears the contacts. */
  readonly subscribe: (cb: () => void) => () => void;
  /** Stops for good (an owner that is going away). */
  readonly dispose: () => void;
}

type TimerWindow = Pick<
  Window,
  'addEventListener' | 'removeEventListener' | 'setTimeout' | 'clearTimeout'
>;

export interface TouchTrackerOptions {
  readonly engine: Engine;
  /** The editor's window: receives the capture-phase pointer listeners and the refresh timer. */
  readonly window: TimerWindow;
  /** `performance.now()` base, like `PointerEvent.timeStamp`. */
  readonly now?: () => number;
  /** The device's 1-finger mode: a lone finger the recogniser holds scrolls, draws or is ignored. */
  readonly oneFingerMode?: () => 'scroll' | 'draw' | 'nothing';
  /** A lifted contact stays listed this long (ms). */
  readonly keepMs?: number;
  /** Publishes at most this often while contacts move (ms). */
  readonly refreshMs?: number;
}

export const TOUCH_KEEP_MS = 1500;
export const TOUCH_REFRESH_MS = 100;

interface Entry {
  readonly id: number;
  readonly type: TouchPointerType;
  readonly startT: number;
  x: number;
  y: number;
  width: number;
  height: number;
  claim: TouchClaim | null;
  palm: boolean;
  /** Was with the recogniser together with another finger: it stays a gesture finger until it lifts. */
  multi: boolean;
  /** Event time of the lift, or `null` while down. */
  endT: number | null;
}

const EMPTY: TouchDetailsSnapshot = Object.freeze({
  contacts: Object.freeze([]),
  lastGesture: null,
});

function pointerTypeOf(value: string): TouchPointerType | null {
  return value === 'pen' || value === 'touch' || value === 'mouse' ? value : null;
}

/** The HUD claim for one router contact (`gestureTouches`: live touches the recogniser holds). */
export function claimOf(
  info: Pick<RouterContactInfo, 'type' | 'route'>,
  palm: boolean,
  gestureTouches: number,
  oneFingerMode: 'scroll' | 'draw' | 'nothing',
): TouchClaim {
  if (palm) return 'palm';
  const stylus = info.type !== 'touch';
  switch (info.route) {
    case 'tool':
      return stylus ? 'pen' : 'draw';
    case 'claim':
      return stylus ? 'pen' : 'gesture';
    case 'pan':
      return 'scroll';
    case 'gesture':
      if (stylus || gestureTouches > 1) return 'gesture';
      return oneFingerMode === 'nothing' ? 'ignored' : oneFingerMode === 'draw' ? 'draw' : 'scroll';
    case 'held':
      return 'gesture';
    case 'ignored':
      return 'ignored';
  }
}

export function createTouchTracker(options: TouchTrackerOptions): TouchTracker {
  const { engine, window: win } = options;
  const now = options.now ?? (() => performance.now());
  const keepMs = options.keepMs ?? TOUCH_KEEP_MS;
  const refreshMs = options.refreshMs ?? TOUCH_REFRESH_MS;
  const mode = options.oneFingerMode ?? (() => 'scroll' as const);
  const entries = new Map<number, Entry>();
  /** Palm ids the shield reported before this tracker saw their down event. */
  const palms = new Set<number>();
  const listeners = new Set<() => void>();
  let lastGesture: GestureEvent | null = null;
  let snap: TouchDetailsSnapshot = EMPTY;
  let timer: ReturnType<Window['setTimeout']> | null = null;
  let timerAt = Infinity;
  let attached = false;
  let disposed = false;
  let offGestures: (() => void) | null = null;

  function routerContacts(): readonly RouterContactInfo[] {
    return engineRuntime(engine)?.router()?.contacts() ?? [];
  }

  /**
   * Re-reads every live contact's claim from the router. A contact the router never saw stays unclaimed; one it
   * claimed and then dropped without a lift reaching this window (a lifecycle exit) ends now.
   */
  function reclaim(): void {
    const live = routerContacts();
    const byId = new Map(live.map((c) => [c.id, c]));
    let gestureTouches = 0;
    for (const c of live) if (c.type === 'touch' && c.route === 'gesture') gestureTouches += 1;
    const oneFinger = mode();
    for (const entry of entries.values()) {
      if (entry.endT !== null) continue;
      const info = byId.get(entry.id);
      if (info === undefined) {
        if (entry.claim !== null) entry.endT = Math.max(entry.startT, now());
        continue;
      }
      // Once two fingers reach the recogniser together it never turns the last one into a scroll or a stroke: a
      // multi-finger tap, hold or pan ends when a finger lifts (ADR-0006 §3). A touch the shield still holds back
      // (`held`) does not count: it may yet turn out to be a palm.
      if (gestureTouches > 1 && info.type === 'touch' && info.route === 'gesture')
        entry.multi = true;
      const touches = entry.multi ? Math.max(gestureTouches, 2) : gestureTouches;
      entry.claim = claimOf(info, entry.palm, touches, oneFinger);
    }
  }

  function publish(): void {
    const t = now();
    for (const [id, entry] of entries) {
      if (entry.endT !== null && (entry.claim === null || t - entry.endT >= keepMs)) {
        entries.delete(id);
        palms.delete(id);
      }
    }
    const contacts: TouchDetail[] = [];
    for (const entry of entries.values()) {
      if (entry.claim === null) continue;
      contacts.push(
        Object.freeze({
          id: entry.id,
          type: entry.type,
          claim: entry.claim,
          x: entry.x,
          y: entry.y,
          widthPt: entry.width,
          heightPt: entry.height,
          durationMs: Math.max(0, (entry.endT ?? t) - entry.startT),
          ended: entry.endT !== null,
        }),
      );
    }
    const unchanged =
      contacts.length === 0 && snap.contacts.length === 0 && snap.lastGesture === lastGesture;
    if (!unchanged) {
      snap = Object.freeze({ contacts: Object.freeze(contacts), lastGesture });
      for (const listener of [...listeners]) listener();
    }
    if (entries.size > 0) schedule(refreshMs);
  }

  function run(): void {
    timer = null;
    timerAt = Infinity;
    if (!attached) return;
    reclaim();
    publish();
  }

  /** Runs `run` after `delay` ms unless an earlier run is already due. */
  function schedule(delay: number): void {
    if (!attached) return;
    const at = now() + delay;
    if (timer !== null) {
      if (timerAt <= at) return;
      win.clearTimeout(timer);
    }
    timerAt = at;
    timer = win.setTimeout(run, delay);
  }

  function track(e: PointerEvent): Entry | null {
    const type = pointerTypeOf(e.pointerType);
    if (type === null) return null;
    let entry = entries.get(e.pointerId);
    if (entry?.endT !== null) {
      entry = {
        id: e.pointerId,
        type,
        startT: e.timeStamp,
        x: e.clientX,
        y: e.clientY,
        width: e.width,
        height: e.height,
        claim: null,
        palm: palms.has(e.pointerId),
        multi: false,
        endT: null,
      };
      entries.set(e.pointerId, entry);
    }
    entry.x = e.clientX;
    entry.y = e.clientY;
    entry.width = e.width;
    entry.height = e.height;
    return entry;
  }

  function onDown(e: PointerEvent): void {
    if (track(e) === null) return;
    // The router sees the down after this capture listener: claim it on the next turn.
    schedule(0);
  }

  function onMove(e: PointerEvent): void {
    const entry = entries.get(e.pointerId);
    if (entry === undefined) {
      // A hover is no contact; a pressed pointer means the tracker started mid-contact: list it once claimed.
      if (e.buttons === 0) return;
      if (track(e) !== null) schedule(0);
      return;
    }
    if (entry.endT !== null) return;
    entry.x = e.clientX;
    entry.y = e.clientY;
    entry.width = e.width;
    entry.height = e.height;
    schedule(refreshMs);
  }

  function onEnd(e: PointerEvent): void {
    const entry = entries.get(e.pointerId);
    if (entry?.endT !== null) return;
    // The router still holds the contact during this capture listener: freeze its last claim now.
    reclaim();
    entry.x = e.clientX;
    entry.y = e.clientY;
    entry.endT = Math.max(entry.startT, e.timeStamp);
    schedule(0);
  }

  function onGesture(event: GestureEvent): void {
    if (event.kind === 'palm') {
      const id = event.detail?.pointerId;
      if (typeof id === 'number') {
        palms.add(id);
        const entry = entries.get(id);
        if (entry?.endT === null) {
          entry.palm = true;
          entry.claim = 'palm';
        }
      }
    }
    lastGesture = event;
    schedule(0);
  }

  const capture: AddEventListenerOptions = { capture: true, passive: true };
  const handlers: readonly [string, (e: PointerEvent) => void][] = [
    ['pointerdown', onDown],
    ['pointermove', onMove],
    ['pointerup', onEnd],
    ['pointercancel', onEnd],
  ];

  function attach(): void {
    if (attached || disposed) return;
    attached = true;
    for (const [type, handler] of handlers)
      win.addEventListener(type, handler as EventListener, capture);
    offGestures = subscribeGestureEvents(engine, onGesture);
  }

  function detach(): void {
    if (!attached) return;
    attached = false;
    for (const [type, handler] of handlers)
      win.removeEventListener(type, handler as EventListener, capture);
    offGestures?.();
    offGestures = null;
    if (timer !== null) win.clearTimeout(timer);
    timer = null;
    timerAt = Infinity;
    entries.clear();
    palms.clear();
    lastGesture = null;
    snap = EMPTY;
  }

  return {
    snapshot: () => snap,
    subscribe: (cb) => {
      listeners.add(cb);
      attach();
      return () => {
        listeners.delete(cb);
        if (listeners.size === 0) detach();
      };
    },
    dispose: () => {
      disposed = true;
      listeners.clear();
      detach();
    },
  };
}
