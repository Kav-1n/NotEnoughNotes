/**
 * Input router (ADR-0006 §1–§3; B1b items 6–9).
 *
 * Listens on `.viewport` for pointer events plus `lostpointercapture`, normalises each into a `RawPointerEvent`
 * (client coordinates, coalesced samples with the `[event]` fallback, predicted samples capped by config) and routes
 * every contact: palm shield first (when B12 installed one), then the selection interceptor, then the active tool or
 * the gesture recogniser. Nothing here reads layout: client → page conversion goes through the host, which caches the
 * viewport rect from a `ResizeObserver` (the one exception is the recogniser's rare `press` effect, which looks up the
 * canvas control under a recognised tap).
 *
 * Canvas controls (HF7, `./canvasControls.ts`): a pen or mouse down on a `data-nen-canvas-control` element takes the
 * `control` route (no tool, no capture); a pen lift within `tapSlopPt` and before `longPressMs` presses it, the mouse
 * keeps its platform click, and a platform click that follows a touch or pen contact on the control is dropped.
 *
 * Contact ends (ADR-0006 §2, B1b item 8): `pointerup` commits; `pointercancel` (reason `system`) and the lifecycle
 * exits `blur`, hidden, `lostpointercapture` and `destroy()` (reason `lifecycle`) discard a stroke shorter than
 * `cancelShortMs` or one that started within `cornerPt` of a bottom screen corner (`onPointerCancel`) and commit any
 * other (`onPointerUp`), so visible ink is never silently dropped. Palm reclassification always rolls back
 * (`onPointerCancel(p, 'palm')`). Every contact that is not a palm (tool, claim, gesture, pan and held contacts) holds
 * one scheduler contact token (E4), released exactly once on lift, cancel, reclassification or reject.
 *
 * A touch has no pointer capture (ADR-0006 §1), so while any contact is down, window fallback listeners route the
 * moves, ups and cancels of live contacts that land outside the viewport (B1b-fix ruling 7.1).
 */
import type { PointerReading, PointerType } from '@/ink';
import type { Clock, TimerCancel } from '@/lib/clock';
import { scheduleClockTimer } from '@/lib/clock';
import type { Point, Unsubscribe } from '@/lib/pure/geometry';
import type { PageAt, PointerClaim, PointerInterceptor, Tool, ToolPointer } from '../types';
import { WHEEL_ZOOM_FACTOR, WHEEL_ZOOM_MAX_DELTA } from '../camera/constants';
import { canvasControlAt, canvasControlOf, createCanvasControls } from './canvasControls';
import { createContactTokens } from './contacts';
import type {
  GestureConfig,
  GestureContact,
  GestureEffect,
  GestureInput,
  GestureRecognizer,
  PalmContactEvent,
  PalmShield,
} from './gesture';

// ---------------------------------------------------------------------------------------------------------------
// Normalised events (also the trace format's event record, see `traces/`)
// ---------------------------------------------------------------------------------------------------------------

/** One reading in client CSS px. */
export interface RawReading {
  readonly x: number;
  readonly y: number;
  readonly t: number;
  readonly pressure: number;
  readonly tiltX: number;
  readonly tiltY: number;
  readonly twist: number;
  readonly altitudeAngle?: number;
  readonly azimuthAngle?: number;
  readonly buttons: number;
}

export type RawPointerKind = 'down' | 'move' | 'up' | 'cancel' | 'hover' | 'leave';

export interface RawPointerEvent {
  readonly kind: RawPointerKind;
  readonly pointerId: number;
  readonly pointerType: PointerType;
  readonly button: number;
  readonly buttons: number;
  /** Event time (ms, `performance.now()` base). */
  readonly t: number;
  /** Client CSS px of the event itself. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly pressure: number;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  /** Coalesced readings (the event itself when the browser has none). */
  readonly samples: readonly RawReading[];
  /** Predicted readings, already capped; empty when prediction is off. */
  readonly predicted: readonly RawReading[];
}

// ---------------------------------------------------------------------------------------------------------------
// Host
// ---------------------------------------------------------------------------------------------------------------

/** Camera operations the router drives (client px; content follows the fingers). */
export interface RouterCamera {
  /** A touch or middle-button gesture takes the camera (stops momentum; records a rollback point). */
  begin(t: number): void;
  dragBy(dxPx: number, dyPx: number): void;
  zoomAt(factor: number, clientX: number, clientY: number): void;
  /** Ends a drag with a fling velocity (client px per ms, content direction). */
  release(vx: number, vy: number): void;
  /** Wheel scroll (positive moves the content up/left). */
  scrollBy(dxPx: number, dyPx: number): void;
  /** Undoes touch-driven camera moves that began at or after `sinceT` (ADR-0006 §2 rule 4). */
  rollback(sinceT: number): void;
  /** A Pencil or mouse contact is about to act on the page: every camera animation stops where it is (PEN-STOP). */
  hold(): void;
  /** No such contact is left: an over-scrolled view may spring back. */
  unhold(): void;
}

export interface RouterCaps {
  readonly coalescedEvents: boolean;
  readonly predictedEvents: boolean;
  readonly twistSeen: boolean;
}

export interface RouterHost {
  tool(): Tool | null;
  interceptor(): PointerInterceptor | null;
  /**
   * The page owning a contact that starts at this client point: the page under it, else the nearest one. `draws`: the
   * contact would draw or claim (a pen or primary mouse button without space-pan, or a touch that a gesture hands to
   * the tool), so a page that cannot take it may tell the user; pans, gesture touches and hover pass `false`.
   */
  ownerAt(clientX: number, clientY: number, draws?: boolean): PageAt | null;
  /** Client point → page pt of `pageId` (valid outside the page too). */
  toPage(pageId: string, clientX: number, clientY: number): Point;
  config(): GestureConfig;
  readonly caps: RouterCaps;
  markPenSeen(): void;
  /** `data-pen-active` on the editor root (02-editor §3.2). */
  setPenActive(active: boolean): void;
  beginContact(): Unsubscribe;
  readonly camera: RouterCamera;
  invoke(actionId: string, clientPoint: Point): void;
  /** Screen size in CSS px for the bottom-corner rule (cached by the host). */
  screen(): { readonly width: number; readonly height: number };
  /** Whether a DOM event target belongs to the canvas (not to an overlay control). */
  isCanvasTarget(target: EventTarget | null): boolean;
  /** Diagnostics: JS time of one `pointermove` and its sample counts. */
  onMoveTimed?(ms: number, coalesced: number, predicted: number): void;
  /** Trace recording tap: every normalised DOM event, before routing. */
  tap?(event: RawPointerEvent): void;
  now(): number;
}

export interface RouterOptions {
  readonly viewport: HTMLElement;
  /** Receives `blur`, and the capture-phase pointer fallback listeners while a contact is down. */
  readonly window: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  readonly onVisibility: (cb: (state: 'visible' | 'hidden') => void) => Unsubscribe;
  readonly clock: Clock;
  readonly host: RouterHost;
  readonly recognizer: GestureRecognizer;
  readonly palm: PalmShield | null;
}

export interface Router {
  /** The page a Pencil or mouse contact that holds the camera is on, if it is on one (PEN-STOP). */
  heldPageId(): string | undefined;
  /** B12: turns a live contact into a palm; its claim gets `onPointerCancel(p, 'palm')` once. */
  reclassifyAsPalm(pointerId: number): void;
  /** B12 `view.panHold`: while active, pen and left-mouse downs pan instead of drawing. */
  setSpacePanActive(active: boolean): void;
  /** Routes a normalised event without DOM side effects (trace replay, tests). */
  inject(event: RawPointerEvent): void;
  /** Ends every contact as a lifecycle exit. */
  endAll(): void;
  /** Number of live contact tokens. */
  readonly liveTokens: number;
  readonly penDown: boolean;
  // region B12 (touch details, INK-9: a read-only view of the live contacts)
  /** The live contacts and where each one went; a fresh array per call. */
  contacts(): readonly RouterContactInfo[];
  // endregion B12
  destroy(): void;
}

// region B12 (touch details, INK-9)
/** One live contact as the router routed it: `ignored` covers palms and contacts no one wanted. */
export interface RouterContactInfo {
  readonly id: number;
  readonly type: PointerType;
  readonly route: 'tool' | 'claim' | 'gesture' | 'pan' | 'ignored' | 'held';
  /** Event time (ms, `performance.now()` base) of the contact's down event. */
  readonly startT: number;
}
// endregion B12

// ---------------------------------------------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------------------------------------------

/** `control`: a pen or mouse contact that went down on a canvas control (HF7); `contacts()` reports it as `ignored`. */
type Route = 'tool' | 'claim' | 'gesture' | 'pan' | 'ignored' | 'held' | 'control';

interface Contact {
  readonly id: number;
  readonly type: PointerType;
  route: Route;
  pageId: string;
  readonly startT: number;
  readonly startX: number;
  readonly startY: number;
  tool: Tool | null;
  claim: PointerClaim | null;
  last: ToolPointer | null;
  lastX: number;
  lastY: number;
  lastT: number;
  held: RawPointerEvent[] | null;
  /** This pen or mouse contact holds the camera still (PEN-STOP). */
  holds: boolean;
  /** Pen/mouse contacts captured on the viewport. */
  captured: boolean;
  /** The canvas control a `control` contact went down on (HF7). */
  control: HTMLElement | null;
  /** Farthest distance (client px) a `control` contact moved from its down point. */
  drift: number;
}

const LINE_PX = 16;
const WINDOW_POINTER_TYPES = ['pointermove', 'pointerup', 'pointercancel'] as const;
const EMPTY: readonly PointerReading[] = Object.freeze([]);
const EMPTY_RAW: readonly RawReading[] = Object.freeze([]);

function asPointerType(value: string): PointerType | null {
  return value === 'pen' || value === 'touch' || value === 'mouse' ? value : null;
}

function readingOf(e: PointerEvent): RawReading {
  const r: {
    x: number;
    y: number;
    t: number;
    pressure: number;
    tiltX: number;
    tiltY: number;
    twist: number;
    buttons: number;
    altitudeAngle?: number;
    azimuthAngle?: number;
  } = {
    x: e.clientX,
    y: e.clientY,
    t: e.timeStamp,
    pressure: e.pressure,
    tiltX: e.tiltX,
    tiltY: e.tiltY,
    twist: e.twist,
    buttons: e.buttons,
  };
  const ext = e as PointerEvent & { altitudeAngle?: unknown; azimuthAngle?: unknown };
  if (typeof ext.altitudeAngle === 'number') r.altitudeAngle = ext.altitudeAngle;
  if (typeof ext.azimuthAngle === 'number') r.azimuthAngle = ext.azimuthAngle;
  return r;
}

/** Normalises a DOM pointer event; `null` for pointer types the engine does not handle. */
export function normalizePointerEvent(
  e: PointerEvent,
  kind: RawPointerKind,
  caps: RouterCaps,
  config: GestureConfig,
): RawPointerEvent | null {
  const pointerType = asPointerType(e.pointerType);
  if (pointerType === null) return null;
  let samples: readonly RawReading[] = EMPTY_RAW;
  let predicted: readonly RawReading[] = EMPTY_RAW;
  if (kind === 'move' || kind === 'hover') {
    const coalesced =
      caps.coalescedEvents && typeof e.getCoalescedEvents === 'function'
        ? e.getCoalescedEvents()
        : [];
    samples = coalesced.length > 0 ? coalesced.map(readingOf) : [readingOf(e)];
    if (kind === 'move' && caps.predictedEvents && typeof e.getPredictedEvents === 'function') {
      const maxSamples = config.predictionMaxSamples;
      const maxMs = config.predictionMaxMs;
      const out: RawReading[] = [];
      for (const p of e.getPredictedEvents()) {
        if (out.length >= maxSamples) break;
        if (p.timeStamp - e.timeStamp > maxMs) break;
        out.push(readingOf(p));
      }
      predicted = out;
    }
  } else if (kind === 'down' || kind === 'up') {
    samples = [readingOf(e)];
  }
  return {
    kind,
    pointerId: e.pointerId,
    pointerType,
    button: e.button,
    buttons: e.buttons,
    t: e.timeStamp,
    x: e.clientX,
    y: e.clientY,
    width: e.width,
    height: e.height,
    pressure: e.pressure,
    shiftKey: e.shiftKey,
    altKey: e.altKey,
    samples,
    predicted,
  };
}

export function createRouter(options: RouterOptions): Router {
  const { viewport, host, clock } = options;
  const recognizer = options.recognizer;
  const palm = options.palm;
  const tokens = createContactTokens(() => host.beginContact());
  const contacts = new Map<number, Contact>();
  /** Touches the recogniser tracks (client px). */
  const gestureContacts = new Map<number, GestureContact>();
  let gestureState: unknown = recognizer.initial();
  let penDownCount = 0;
  let penBusyUntil = -Infinity;
  /** Latest monotonic event-clock sample and its wall time, so timers and `endAll()` stay on the event clock (HF4c). */
  let lastEventT = Number.NEGATIVE_INFINITY;
  let lastEventWallT = 0;
  let penSeen = false;
  let penActiveTimer: TimerCancel | null = null;
  let spacePan = false;
  let destroyed = false;
  let gestureScale = 1;
  /** Whether the window fallback listeners are attached (`syncWindowListeners`). */
  let windowAttached = false;
  const listeners: Unsubscribe[] = [];
  const controls = createCanvasControls(viewport, () => host.now());

  // --- helpers -----------------------------------------------------------------------------------------------

  function toReadings(
    pageId: string,
    raw: readonly RawReading[],
    type: PointerType,
  ): PointerReading[] {
    const out: PointerReading[] = [];
    for (const r of raw) {
      const at = host.toPage(pageId, r.x, r.y);
      const reading: {
        x: number;
        y: number;
        t: number;
        pressure: number;
        tiltX: number;
        tiltY: number;
        twist: number;
        buttons: number;
        pointerType: PointerType;
        altitudeAngle?: number;
        azimuthAngle?: number;
      } = {
        x: at.x,
        y: at.y,
        t: r.t,
        pressure: r.pressure,
        tiltX: r.tiltX,
        tiltY: r.tiltY,
        twist: r.twist,
        buttons: r.buttons,
        pointerType: type,
      };
      if (r.altitudeAngle !== undefined) reading.altitudeAngle = r.altitudeAngle;
      if (r.azimuthAngle !== undefined) reading.azimuthAngle = r.azimuthAngle;
      out.push(reading);
    }
    return out;
  }

  function pointerOf(c: Contact, e: RawPointerEvent, withSamples: boolean): ToolPointer {
    const samples = withSamples ? toReadings(c.pageId, e.samples, c.type) : EMPTY;
    const predicted =
      withSamples && e.predicted.length > 0 ? toReadings(c.pageId, e.predicted, c.type) : EMPTY;
    const lastSample = samples[samples.length - 1];
    const at =
      lastSample !== undefined
        ? { x: lastSample.x, y: lastSample.y }
        : host.toPage(c.pageId, e.x, e.y);
    return {
      pointerId: e.pointerId,
      pointerType: c.type,
      pageId: c.pageId,
      at,
      client: { x: e.x, y: e.y },
      samples,
      predicted,
      t: e.t,
      buttons: e.buttons,
      twistSeen: host.caps.twistSeen,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
    };
  }

  /** The last pointer of a contact, re-stamped for an end without usable coordinates. */
  function endPointer(c: Contact, t: number): ToolPointer {
    const base = c.last;
    if (base === null) {
      return {
        pointerId: c.id,
        pointerType: c.type,
        pageId: c.pageId,
        at: host.toPage(c.pageId, c.lastX, c.lastY),
        client: { x: c.lastX, y: c.lastY },
        samples: EMPTY,
        predicted: EMPTY,
        t,
        buttons: 0,
        twistSeen: host.caps.twistSeen,
        shiftKey: false,
        altKey: false,
      };
    }
    return { ...base, samples: EMPTY, predicted: EMPTY, t, buttons: 0 };
  }

  function target(c: Contact): PointerClaim | Tool | null {
    return c.route === 'claim' ? c.claim : c.route === 'tool' ? c.tool : null;
  }

  function safely(label: string, fn: () => void): void {
    try {
      fn();
    } catch (error) {
      console.error(`[engine] ${label} failed`, error);
    }
  }

  function noteEventClock(eventT: number): void {
    const reanchorMs = host.config().eventClockReanchorMs;
    if (eventT >= lastEventT || eventT < lastEventT - reanchorMs) {
      lastEventT = eventT;
      lastEventWallT = host.now();
    }
  }

  function eventNow(): number {
    return Number.isFinite(lastEventT)
      ? lastEventT + Math.max(0, host.now() - lastEventWallT)
      : host.now();
  }

  function setPenActive(active: boolean): void {
    penActiveTimer?.();
    penActiveTimer = null;
    host.setPenActive(active);
  }

  function noteEnd(c: Contact, t: number): void {
    if (c.type === 'pen') {
      penDownCount = Math.max(0, penDownCount - 1);
      const lockout = host.config().penLockoutMs;
      penBusyUntil = Math.max(penBusyUntil, t + lockout);
      if (penDownCount === 0 && !destroyed) {
        penActiveTimer?.();
        penActiveTimer = scheduleClockTimer(clock, lockout, () => {
          penActiveTimer = null;
          if (penDownCount === 0) host.setPenActive(false);
        });
      }
    }
  }

  /** Adds a live contact; the window fallback listeners stay attached while any contact is down. */
  function track(c: Contact): void {
    contacts.set(c.id, c);
    syncWindowListeners();
  }

  function untrack(id: number): void {
    contacts.delete(id);
    syncWindowListeners();
  }

  /** After an ended contact's tool has run: the page is free again once no contact holds it (PEN-STOP). */
  function letGo(c: Contact): void {
    if (!c.holds) return;
    c.holds = false;
    for (const other of contacts.values()) if (other.holds) return;
    safely('camera unhold', () => {
      host.camera.unhold();
    });
  }

  function release(c: Contact): void {
    untrack(c.id);
    tokens.release(c.id);
    if (c.captured) {
      c.captured = false;
      try {
        if (viewport.hasPointerCapture(c.id)) viewport.releasePointerCapture(c.id);
      } catch {
        // The pointer is already gone; nothing to release.
      }
    }
  }

  function inBottomCorner(x: number, y: number, cornerPt: number): boolean {
    const { width, height } = host.screen();
    return y >= height - cornerPt && (x <= cornerPt || x >= width - cornerPt);
  }

  /** Ends a tool or claim contact by the ADR-0006 §2 cancel rules. */
  function endByCancel(c: Contact, reason: 'system' | 'lifecycle', tEnd: number): void {
    const cfg = host.config();
    // A lifecycle exit has no event timestamp; never let it end before the last sample seen.
    const t = Math.max(tEnd, c.lastT);
    const discard =
      t - c.startT < cfg.cancelShortMs || inBottomCorner(c.startX, c.startY, cfg.cornerPt);
    const tgt = target(c);
    const p = endPointer(c, t);
    release(c);
    noteEnd(c, t);
    if (tgt === null) return;
    if (discard)
      safely('pointer cancel', () => {
        tgt.onPointerCancel(p, reason);
      });
    else
      safely('pointer up', () => {
        tgt.onPointerUp(p);
      });
  }

  function stepGesture(input: GestureInput): void {
    const result = recognizer.step(gestureState, input, host.config());
    gestureState = result.state;
    for (const effect of result.effects) applyEffect(effect, input.t);
  }

  function applyEffect(effect: GestureEffect, t: number): void {
    switch (effect.kind) {
      case 'claimCamera': {
        let since = t;
        for (const id of effect.ids) {
          const c = contacts.get(id);
          if (c !== undefined) since = Math.min(since, c.startT);
        }
        host.camera.begin(since);
        return;
      }
      case 'pan':
        host.camera.dragBy(effect.dx, effect.dy);
        return;
      case 'zoom':
        host.camera.zoomAt(effect.factor, effect.cx, effect.cy);
        return;
      case 'momentum':
        host.camera.release(effect.vx, effect.vy);
        return;
      case 'release':
        host.camera.release(0, 0);
        return;
      case 'invoke':
        safely('gesture action', () => {
          host.invoke(effect.actionId, effect.point);
        });
        return;
      case 'press':
        safely('canvas control press', () => {
          const control = canvasControlAt(viewport, effect.point.x, effect.point.y);
          if (control !== null) controls.press(control);
        });
        return;
      case 'claimTool': {
        const c = contacts.get(effect.id);
        if (c?.route !== 'gesture') return;
        gestureContacts.delete(c.id);
        // A promoted touch draws, so it asks for its page with intent (B1b-fix ruling 17): over an
        // unopened page `ownerAt` tells the user and retries the page, and the touch is refused like
        // one with no tool.
        const owner = host.ownerAt(c.startX, c.startY, true);
        const tool = owner === null ? null : host.tool();
        if (owner === null || tool === null) {
          c.route = 'ignored';
          tokens.release(c.id);
          return;
        }
        // The tool works on the owner's page. A down-time pointer of another page (the camera or the
        // layout moved since the down) is dropped, so the first pointer is rebuilt on the owner's page.
        if (c.last !== null && c.last.pageId !== owner.pageId) c.last = null;
        c.pageId = owner.pageId;
        c.route = 'tool';
        c.tool = tool;
        // Keeps the token the gesture contact holds (a second acquire is a no-op).
        tokens.acquire(c.id);
        const p = endPointer(c, t);
        c.last = p;
        safely('pointer down', () => {
          tool.onPointerDown(p);
        });
        return;
      }
      // region B12 (timer and installer effects)
      case 'timer':
        scheduleGestureTimer(effect.at);
        return;
      case 'call':
        safely('gesture effect', effect.run);
        return;
      // endregion B12
    }
  }

  function gestureList(): GestureContact[] {
    return [...gestureContacts.values()];
  }

  function endGestureContact(c: Contact, kind: 'up' | 'cancel', t: number): void {
    release(c);
    if (!gestureContacts.delete(c.id)) return;
    stepGesture({ kind, id: c.id, t, contacts: gestureList() });
  }

  // --- routing -----------------------------------------------------------------------------------------------

  function startToolContact(c: Contact, e: RawPointerEvent): void {
    const p = pointerOf(c, e, true);
    c.last = p;
    const intercept = host.interceptor();
    const claim = intercept === null ? null : intercept(p);
    tokens.acquire(c.id);
    if (claim !== null) {
      c.route = 'claim';
      c.claim = claim;
      return;
    }
    const tool = host.tool();
    if (tool === null) {
      tokens.release(c.id);
      c.route = 'ignored';
      return;
    }
    c.route = 'tool';
    c.tool = tool;
    safely('pointer down', () => {
      tool.onPointerDown(p);
    });
  }

  /** `control`: the canvas control the DOM down landed on (HF7), `null` elsewhere and for replays and injections. */
  function onDown(e: RawPointerEvent, control: HTMLElement | null = null): Contact | null {
    const stale = contacts.get(e.pointerId);
    if (stale !== undefined) endContact(stale, 'lifecycle', e.t);
    // Only a pen or primary mouse contact without space-pan draws or claims here (touch claims need an open page).
    const draws =
      control === null &&
      (e.pointerType === 'pen' || (e.pointerType === 'mouse' && e.button === 0)) &&
      !spacePan;
    const c: Contact = {
      id: e.pointerId,
      type: e.pointerType,
      route: 'ignored',
      pageId: '',
      startT: e.t,
      startX: e.x,
      startY: e.y,
      tool: null,
      claim: null,
      last: null,
      lastX: e.x,
      lastY: e.y,
      lastT: e.t,
      held: null,
      holds: false,
      captured: false,
      control: null,
      drift: 0,
    };
    track(c);

    if (e.pointerType === 'pen') {
      if (!penSeen) {
        penSeen = true;
        safely('markPenSeen', () => {
          host.markPenSeen();
        });
      }
      penDownCount += 1;
      setPenActive(true);
      // Pen-down ends touch gestures (ADR-0006 §1).
      stepGesture({ kind: 'penDown', t: e.t });
    }

    // PEN-STOP: a contact that will act on the page stops it first, so the page is looked up and every sample mapped on
    // a view that stands still. After `penDown`, whose release of a finger drag may have started a spring back.
    if (draws && (host.tool() !== null || host.interceptor() !== null)) {
      c.holds = true;
      host.camera.hold();
    }
    const owner = host.ownerAt(e.x, e.y, draws);
    c.pageId = owner?.pageId ?? '';

    if (e.pointerType === 'touch') {
      if (penDownCount > 0 || e.t < penBusyUntil) return c; // pen lockout
      // region B12 (draw-mode handover, ADR-0006 §2 rule 8)
      if (palm !== null && handover(c, e)) return c;
      // endregion B12
      const others = [...contacts.values()].some(
        (o) => o !== c && o.type === 'touch' && o.route !== 'ignored',
      );
      if (!others && owner !== null) {
        const intercept = host.interceptor();
        if (intercept !== null) {
          const p = pointerOf(c, e, true);
          c.last = p;
          const claim = intercept(p);
          if (claim !== null) {
            if (palm?.isRelaxed?.(c.id) === true) {
              safely('palm cancel', () => {
                claim.onPointerCancel(p, 'palm');
              });
              palm.rejectRelaxed?.(c.id);
              return c;
            }
            c.route = 'claim';
            c.claim = claim;
            tokens.acquire(c.id);
            return c;
          }
        }
      }
      c.route = 'gesture';
      tokens.acquire(c.id);
      gestureContacts.set(c.id, { id: c.id, x: e.x, y: e.y, t: e.t });
      stepGesture({ kind: 'down', id: c.id, t: e.t, contacts: gestureList() });
      // region B12 (a 1-finger draw claimed in this step keeps its down samples)
      if (palm !== null) feedDownSamples(c, e);
      // endregion B12
      return c;
    }

    // Pen and mouse.
    const middle = e.pointerType === 'mouse' && e.button === 1;
    const left = e.pointerType === 'pen' || e.button === 0;
    if (middle || (left && spacePan)) {
      c.route = 'pan';
      tokens.acquire(c.id);
      host.camera.begin(e.t);
      return c;
    }
    // HF7: a canvas control is no drawing surface; a pen tap presses it on lift, the mouse keeps its platform click.
    if (left && control !== null) {
      c.route = 'control';
      c.control = control;
      return c;
    }
    if (!left || owner === null) return c;
    startToolContact(c, e);
    return c;
  }

  function onMove(e: RawPointerEvent, c: Contact): void {
    const dx = e.x - c.lastX;
    const dy = e.y - c.lastY;
    c.lastX = e.x;
    c.lastY = e.y;
    c.lastT = e.t;
    if (c.type === 'pen') penBusyUntil = Math.max(penBusyUntil, e.t + host.config().penLockoutMs);
    switch (c.route) {
      case 'tool':
      case 'claim': {
        const tgt = target(c);
        if (tgt === null) return;
        const p = pointerOf(c, e, true);
        c.last = p;
        safely('pointer move', () => {
          tgt.onPointerMove(p);
        });
        return;
      }
      case 'gesture': {
        gestureContacts.set(c.id, { id: c.id, x: e.x, y: e.y, t: e.t });
        stepGesture({ kind: 'move', t: e.t, contacts: gestureList() });
        return;
      }
      case 'pan':
        if (dx !== 0 || dy !== 0) host.camera.dragBy(dx, dy);
        return;
      case 'control':
        c.drift = Math.max(c.drift, Math.hypot(e.x - c.startX, e.y - c.startY));
        return;
      case 'ignored':
      case 'held':
        return;
    }
  }

  function onUp(e: RawPointerEvent, c: Contact): void {
    liftContact(e, c);
    letGo(c);
  }

  function liftContact(e: RawPointerEvent, c: Contact): void {
    switch (c.route) {
      case 'tool':
      case 'claim': {
        const tgt = target(c);
        const p = pointerOf(c, e, true);
        release(c);
        noteEnd(c, e.t);
        if (tgt !== null)
          safely('pointer up', () => {
            tgt.onPointerUp(p);
          });
        return;
      }
      case 'gesture':
        endGestureContact(c, 'up', e.t);
        return;
      case 'pan':
        release(c);
        noteEnd(c, e.t);
        host.camera.release(0, 0);
        return;
      case 'control': {
        release(c);
        noteEnd(c, e.t);
        // HF7: a pen tap presses the control; a drag past tap slop or a long press presses nothing.
        const cfg = host.config();
        const drift = Math.max(c.drift, Math.hypot(e.x - c.startX, e.y - c.startY));
        const control = c.control;
        if (
          c.type === 'pen' &&
          control !== null &&
          drift <= cfg.tapSlopPt &&
          e.t - c.startT < cfg.longPressMs
        ) {
          safely('canvas control press', () => {
            controls.press(control);
          });
        }
        return;
      }
      case 'ignored':
      case 'held':
        release(c);
        noteEnd(c, e.t);
        return;
    }
  }

  /** Ends a contact for a cancel or lifecycle exit. */
  function endContact(c: Contact, reason: 'system' | 'lifecycle', t: number): void {
    dropContact(c, reason, t);
    letGo(c);
  }

  function dropContact(c: Contact, reason: 'system' | 'lifecycle', t: number): void {
    switch (c.route) {
      case 'tool':
      case 'claim':
        endByCancel(c, reason, t);
        return;
      case 'gesture':
        endGestureContact(c, 'cancel', t);
        return;
      case 'pan':
        release(c);
        noteEnd(c, t);
        host.camera.release(0, 0);
        return;
      case 'control':
      case 'ignored':
      case 'held':
        release(c);
        noteEnd(c, t);
        return;
    }
  }

  function onHover(e: RawPointerEvent): void {
    if (e.pointerType !== 'pen') return;
    penBusyUntil = Math.max(penBusyUntil, e.t + host.config().penLockoutMs);
    if (!penSeen) {
      penSeen = true;
      safely('markPenSeen', () => {
        host.markPenSeen();
      });
    }
    const tool = host.tool();
    if (tool?.onHover === undefined) return;
    if (e.kind === 'leave') {
      safely('hover', () => tool.onHover?.(null));
      return;
    }
    const owner = host.ownerAt(e.x, e.y);
    if (owner === null) {
      safely('hover', () => tool.onHover?.(null));
      return;
    }
    const hover: Contact = {
      id: e.pointerId,
      type: 'pen',
      route: 'ignored',
      pageId: owner.pageId,
      startT: e.t,
      startX: e.x,
      startY: e.y,
      tool: null,
      claim: null,
      last: null,
      lastX: e.x,
      lastY: e.y,
      lastT: e.t,
      held: null,
      holds: false,
      captured: false,
      control: null,
      drift: 0,
    };
    const p = pointerOf(hover, e, true);
    safely('hover', () => tool.onHover?.(p));
  }

  function palmEvent(e: RawPointerEvent): PalmContactEvent {
    return {
      kind: e.kind === 'leave' ? 'hover' : e.kind,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      client: { x: e.x, y: e.y },
      t: e.t,
      width: e.width,
      height: e.height,
      pressure: e.pressure,
    };
  }

  /**
   * Routes one event. `fromHold`: a replay of an event the palm shield held (already seen by it). `control`: the
   * canvas control a DOM down landed on (HF7).
   */
  function handle(
    e: RawPointerEvent,
    fromHold: boolean,
    control: HTMLElement | null = null,
  ): Contact | null {
    if (destroyed) return null;
    if (!fromHold) noteEventClock(e.t);
    const existing = contacts.get(e.pointerId);
    if (palm !== null && !fromHold) {
      let verdict: 'pass' | 'hold' | 'reject' = 'pass';
      try {
        verdict = palm.see(palmEvent(e));
      } catch (error) {
        console.error('[engine] palm shield failed', error);
      }
      if (existing !== undefined && e.kind === 'move' && verdict === 'reject') {
        // A palm found on move (ADR-0006 §2 rule 1; B1b-fix ruling 7.4); a held contact is rejected.
        reclassifyAsPalm(e.pointerId);
        return null;
      }
      if (existing?.route === 'held') {
        existing.held?.push(e);
        return existing;
      }
      if (e.kind === 'down') {
        if (verdict === 'reject') {
          const c = onDownIgnored(e);
          return c;
        }
        if (verdict === 'hold' && e.pointerType === 'touch') {
          const c = onDownIgnored(e);
          c.route = 'held';
          c.held = [e];
          // Undecided, not yet a palm: it holds a token until it is released, rejected or lifts (E4).
          tokens.acquire(c.id);
          return c;
        }
      }
    }
    switch (e.kind) {
      case 'down':
        return onDown(e, control);
      case 'move': {
        if (existing === undefined) return null;
        onMove(e, existing);
        return existing;
      }
      case 'up':
        if (existing !== undefined) onUp(e, existing);
        return null;
      case 'cancel':
        if (existing !== undefined) endContact(existing, 'system', e.t);
        return null;
      case 'hover':
      case 'leave':
        if (existing === undefined) onHover(e);
        return null;
    }
  }

  function onDownIgnored(e: RawPointerEvent): Contact {
    const stale = contacts.get(e.pointerId);
    if (stale !== undefined) endContact(stale, 'lifecycle', e.t);
    const c: Contact = {
      id: e.pointerId,
      type: e.pointerType,
      route: 'ignored',
      pageId: '',
      startT: e.t,
      startX: e.x,
      startY: e.y,
      tool: null,
      claim: null,
      last: null,
      lastX: e.x,
      lastY: e.y,
      lastT: e.t,
      held: null,
      holds: false,
      captured: false,
      control: null,
      drift: 0,
    };
    track(c);
    return c;
  }

  // --- palm hooks --------------------------------------------------------------------------------------------

  function reclassifyAsPalm(pointerId: number): void {
    const c = contacts.get(pointerId);
    if (c === undefined) return;
    const t = eventNow();
    switch (c.route) {
      case 'tool':
      case 'claim': {
        const tgt = target(c);
        const p = endPointer(c, t);
        tokens.release(c.id);
        c.route = 'ignored';
        c.tool = null;
        c.claim = null;
        if (tgt !== null)
          safely('palm cancel', () => {
            tgt.onPointerCancel(p, 'palm');
          });
        return;
      }
      case 'gesture':
        gestureContacts.delete(c.id);
        c.route = 'ignored';
        tokens.release(c.id);
        stepGesture({ kind: 'cancel', id: c.id, t, contacts: gestureList() });
        return;
      case 'held':
        c.held = null;
        c.route = 'ignored';
        tokens.release(c.id);
        return;
      case 'pan':
      case 'control':
      case 'ignored':
        return;
    }
  }

  const palmUnsub =
    palm === null
      ? null
      : palm.connect({
          release(pointerId) {
            const c = contacts.get(pointerId);
            if (c?.route !== 'held' || c.held === null) return;
            const buffered = [...c.held].sort((a, b) => a.t - b.t);
            // The replayed down takes a token again if its route needs one (held touches are never captured).
            tokens.release(pointerId);
            untrack(pointerId);
            for (const e of buffered) handle(e, true);
          },
          reject(pointerId) {
            const c = contacts.get(pointerId);
            if (c?.route !== 'held') return;
            const ended = c.held?.some((e) => e.kind === 'up' || e.kind === 'cancel') ?? false;
            c.held = null;
            c.route = 'ignored';
            tokens.release(pointerId);
            if (ended) untrack(pointerId);
          },
          reclassifyAsPalm,
          rollbackCamera(sinceT) {
            host.camera.rollback(sinceT);
          },
          // region B12 (merged release)
          releaseAll(pointerIds) {
            releaseHeld(pointerIds);
          },
          discard(pointerId) {
            discardHeld(pointerId);
          },
          isClaimed(pointerId) {
            const route = contacts.get(pointerId)?.route;
            return route === 'tool' || route === 'claim';
          },
          // endregion B12
        });

  // --- DOM wiring --------------------------------------------------------------------------------------------

  function inFocusedEditable(t: EventTarget | null): boolean {
    const active = viewport.ownerDocument.activeElement;
    if (active?.getAttribute('contenteditable') !== 'true') return false;
    if (!viewport.contains(active) || active.closest('.text-layer') === null) return false;
    return t !== null && t instanceof Node && active.contains(t);
  }

  /** Pointer ids whose down landed in the focused editable (T4): never claimed, captured or prevented. */
  const editableIds = new Set<number>();
  /**
   * Active single-touch downs inside a focused editable, updated with each move's latest position so a second
   * finger can promote them into a 2-finger gesture without a jump (ADR-0006 §3; HF4c rank 4).
   */
  const editableTouches = new Map<number, RawPointerEvent>();

  function listen<K extends keyof HTMLElementEventMap>(
    type: K,
    fn: (e: HTMLElementEventMap[K]) => void,
    opts?: AddEventListenerOptions,
  ): void {
    viewport.addEventListener(type, fn, opts);
    listeners.push(() => {
      viewport.removeEventListener(type, fn, opts);
    });
  }

  function listenAny(type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void {
    viewport.addEventListener(type, fn, opts);
    listeners.push(() => {
      viewport.removeEventListener(type, fn, opts);
    });
  }

  /** Touches that are not palms (`ignored` left out; B1b-fix ruling 7.3): the T4 editable rule counts these. */
  function touchCount(): number {
    let n = 0;
    for (const c of contacts.values()) if (c.type === 'touch' && c.route !== 'ignored') n += 1;
    return n;
  }

  /** Any touch on the glass, palms and pen-lockout touches included (WebKit gesture events then come from it). */
  function anyTouchDown(): boolean {
    for (const c of contacts.values()) if (c.type === 'touch') return true;
    return false;
  }

  function clearEditable(id: number): boolean {
    const hadTouch = editableTouches.delete(id);
    const hadId = editableIds.delete(id);
    if (hadTouch) syncWindowListeners();
    return hadId;
  }

  listen('pointerdown', (e) => {
    // A new down ends any earlier use of this id: an editable down whose up landed elsewhere must not mask it.
    clearEditable(e.pointerId);
    const type = asPointerType(e.pointerType);
    if (type === null || !host.isCanvasTarget(e.target)) return;
    const editable =
      (type !== 'touch' || (touchCount() === 0 && editableTouches.size === 0)) &&
      inFocusedEditable(e.target);
    if (editable) {
      editableIds.add(e.pointerId);
      if (type === 'touch') {
        const down = normalizePointerEvent(e, 'down', host.caps, host.config());
        if (down !== null) {
          editableTouches.set(e.pointerId, down);
          syncWindowListeners();
        }
      }
      return;
    }
    if (type === 'touch' && editableTouches.size > 0) {
      for (const [id, latest] of [...editableTouches]) {
        editableTouches.delete(id);
        editableIds.delete(id);
        const promoted: RawPointerEvent = {
          ...latest,
          t: e.timeStamp,
          samples: [
            {
              x: latest.x,
              y: latest.y,
              t: e.timeStamp,
              buttons: latest.buttons,
              pressure: latest.pressure,
              tiltX: 0,
              tiltY: 0,
              twist: 0,
            },
          ],
        };
        host.tap?.(promoted);
        handle(promoted, false);
      }
      syncWindowListeners();
    }
    const raw = normalizePointerEvent(e, 'down', host.caps, host.config());
    if (raw === null) return;
    host.tap?.(raw);
    // HF7: a touch or pen down on a canvas control (palms and locked-out touches too) owns its platform click.
    const control = canvasControlOf(viewport, e.target);
    if (control !== null && type !== 'mouse') controls.contactDown(e.pointerId, control);
    const c = handle(raw, false, control);
    if (type !== 'touch') e.preventDefault();
    if (
      c !== null &&
      type !== 'touch' &&
      c.route !== 'ignored' &&
      c.route !== 'held' &&
      c.route !== 'control'
    ) {
      try {
        viewport.setPointerCapture(e.pointerId);
        c.captured = true;
      } catch {
        // Capture can fail for a pointer that is already up; the contact still ends on pointerup.
      }
    }
  });

  function routeTimedMove(raw: RawPointerEvent, start: number): void {
    const route = contacts.get(raw.pointerId)?.route;
    handle(raw, false);
    if (raw.kind === 'move' && route !== undefined && route !== 'gesture') {
      host.onMoveTimed?.(performance.now() - start, raw.samples.length, raw.predicted.length);
    }
  }

  listen('pointermove', (e) => {
    if (editableIds.has(e.pointerId)) {
      const prev = editableTouches.get(e.pointerId);
      if (prev !== undefined) {
        editableTouches.set(e.pointerId, {
          ...prev,
          x: e.clientX,
          y: e.clientY,
          t: e.timeStamp,
          width: e.width,
          height: e.height,
          pressure: e.pressure,
        });
      }
      return;
    }
    const start = performance.now();
    const c = contacts.get(e.pointerId);
    const kind: RawPointerKind = c === undefined ? 'hover' : 'move';
    if (kind === 'hover' && e.pointerType !== 'pen') return;
    const raw = normalizePointerEvent(e, kind, host.caps, host.config());
    if (raw === null) return;
    host.tap?.(raw);
    routeTimedMove(raw, start);
  });

  listen('pointerup', (e) => {
    controls.contactEnd(e.pointerId);
    if (clearEditable(e.pointerId)) return;
    const raw = normalizePointerEvent(e, 'up', host.caps, host.config());
    if (raw === null) return;
    host.tap?.(raw);
    handle(raw, false);
  });

  listen('pointercancel', (e) => {
    controls.contactEnd(e.pointerId);
    if (clearEditable(e.pointerId)) return;
    const raw = normalizePointerEvent(e, 'cancel', host.caps, host.config());
    if (raw === null) return;
    host.tap?.(raw);
    handle(raw, false);
  });

  // Window fallback (B1b-fix ruling 7.1). A touch has no pointer capture, so its move, up or cancel can land outside
  // the viewport (over EditorChrome) and never reach the listeners above; its contact would then stay down and wedge
  // every later two-finger gesture. While any contact or editable touch is down, capture-phase window listeners route
  // those events for live contacts and clear editable touches that lift outside the viewport (HF4c finding 2).
  function onWindowPointer(e: PointerEvent): void {
    if (e.composedPath().includes(viewport)) return;
    if (e.type === 'pointerup' || e.type === 'pointercancel') {
      controls.contactEnd(e.pointerId);
      if (clearEditable(e.pointerId)) return;
    }
    if (!contacts.has(e.pointerId)) return;
    const kind: RawPointerKind =
      e.type === 'pointermove' ? 'move' : e.type === 'pointerup' ? 'up' : 'cancel';
    const start = performance.now();
    const raw = normalizePointerEvent(e, kind, host.caps, host.config());
    if (raw === null) return;
    host.tap?.(raw);
    routeTimedMove(raw, start);
  }

  function syncWindowListeners(): void {
    const want = !destroyed && (contacts.size > 0 || editableTouches.size > 0);
    if (want === windowAttached) return;
    windowAttached = want;
    for (const type of WINDOW_POINTER_TYPES) {
      if (want) options.window.addEventListener(type, onWindowPointer, true);
      else options.window.removeEventListener(type, onWindowPointer, true);
    }
  }

  listen('lostpointercapture', (e) => {
    const c = contacts.get(e.pointerId);
    if (!c?.captured) return;
    c.captured = false;
    endContact(c, 'lifecycle', e.timeStamp);
  });

  listen('pointerleave', (e) => {
    if (e.pointerType !== 'pen' || contacts.has(e.pointerId)) return;
    const raw = normalizePointerEvent(e, 'leave', host.caps, host.config());
    if (raw !== null) handle(raw, false);
  });

  // Non-passive touch listeners exist only to preventDefault (ADR-0006 §1, §7).
  const touchGuard = (e: Event): void => {
    const te = e as TouchEvent;
    // region B12 (Safari-tab edge guard, ADR-0006 §2 rule 7: prevented even over a focused text box)
    if (e.type === 'touchstart' && edgeTouchStart(te)) {
      if (e.cancelable) e.preventDefault();
      return;
    }
    // endregion B12
    if (te.touches.length === 1 && inFocusedEditable(e.target)) return;
    // region B12 (three fingers go to iPadOS while a canvas text box is edited, ADR-0006 §3)
    if (palm !== null && te.touches.length >= 3 && textBoxFocused()) return;
    // endregion B12
    if (e.cancelable) e.preventDefault();
  };
  listenAny('touchstart', touchGuard, { passive: false });
  listenAny('touchmove', touchGuard, { passive: false });

  // WebKit gesture events: always prevented; on desktop Safari a trackpad pinch zooms around the pointer.
  const gestureEvent = (e: Event): void => {
    e.preventDefault();
    const ge = e as Event & { scale?: number; clientX?: number; clientY?: number };
    if (e.type === 'gesturestart') {
      gestureScale = 1;
      return;
    }
    if (e.type !== 'gesturechange') return;
    const scale = typeof ge.scale === 'number' && ge.scale > 0 ? ge.scale : 1;
    const factor = scale / gestureScale;
    // Kept up to date under a touch too (the pointer pinch owns it), so a late event replays nothing.
    gestureScale = scale;
    if (factor !== 1 && !anyTouchDown())
      host.camera.zoomAt(factor, ge.clientX ?? 0, ge.clientY ?? 0);
  };
  listenAny('gesturestart', gestureEvent, { passive: false });
  listenAny('gesturechange', gestureEvent, { passive: false });
  listenAny('gestureend', gestureEvent, { passive: false });

  listen(
    'wheel',
    (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? host.screen().height : 1;
      let dx = e.deltaX * unit;
      let dy = e.deltaY * unit;
      if (e.ctrlKey || e.metaKey) {
        const delta = Math.max(-WHEEL_ZOOM_MAX_DELTA, Math.min(WHEEL_ZOOM_MAX_DELTA, dy));
        host.camera.zoomAt(Math.exp(-delta * WHEEL_ZOOM_FACTOR), e.clientX, e.clientY);
        return;
      }
      if (e.shiftKey && dx === 0) {
        dx = dy;
        dy = 0;
      }
      host.camera.scrollBy(dx, dy);
    },
    { passive: false },
  );

  const preventUnlessEditable = (e: Event): void => {
    if (inFocusedEditable(e.target)) return;
    e.preventDefault();
  };
  listenAny('contextmenu', preventUnlessEditable);
  listenAny('selectstart', preventUnlessEditable);
  listenAny('dragstart', preventUnlessEditable);

  // HF7: a platform click on a canvas control right after a touch or pen contact on it is that contact's click; the
  // engine already pressed the control or rejected the contact, so it is dropped (one page per press).
  listen(
    'click',
    (e) => {
      controls.filterClick(e);
    },
    { capture: true },
  );

  const onBlur = (): void => {
    endAll();
  };
  options.window.addEventListener('blur', onBlur);
  listeners.push(() => {
    options.window.removeEventListener('blur', onBlur);
  });
  listeners.push(
    options.onVisibility((state) => {
      if (state === 'hidden') endAll();
    }),
  );

  // region B12 (router hook points: palm handover, 1-finger modes, hover preview)
  /** The recogniser's pending `timer` effect: one at a time, a later one replaces it. */
  let gestureTimer: TimerCancel | null = null;

  /**
   * A 1-finger draw claim (`claimTool`) goes through the shared claim (B1b-fix ruling 17: the page owner with `draws`,
   * refused over an unopened page), which starts the tool stroke from `endPointer`, without samples. When that claim
   * happened inside the down's own step, the down event's coalesced samples (position, pressure) follow as the
   * stroke's first move, so the stroke keeps its first point and a 1-finger tap in Draw mode leaves a dot.
   */
  function feedDownSamples(c: Contact, e: RawPointerEvent): void {
    const tool = c.tool;
    if (c.route !== 'tool' || tool === null || c.lastT !== e.t || e.samples.length === 0) return;
    const p = pointerOf(c, e, true);
    c.last = p;
    safely('pointer move', () => {
      tool.onPointerMove(p);
    });
  }

  function scheduleGestureTimer(at: number): void {
    gestureTimer?.();
    gestureTimer = null;
    if (destroyed || !Number.isFinite(at) || recognizer.tick === undefined) return;
    gestureTimer = scheduleClockTimer(clock, Math.max(0, at - eventNow()), onGestureTimer);
  }

  function onGestureTimer(): void {
    gestureTimer = null;
    if (destroyed || recognizer.tick === undefined) return;
    const t = eventNow();
    const result = recognizer.tick(gestureState, t, gestureList(), host.config());
    gestureState = result.state;
    for (const effect of result.effects) applyEffect(effect, t);
  }

  listeners.push(() => {
    gestureTimer?.();
    gestureTimer = null;
  });

  /**
   * Draw-mode handover (ADR-0006 §2 rule 8): while exactly one other touch draws (`tool`) or holds a selection claim,
   * a second finger within `handoverMs` of its down cancels that provisional stroke or claim (reason `palm`) and both
   * fingers start a 2-finger gesture; a later second finger is ignored until the first lifts. `true` when the down was
   * handled here.
   */
  function handover(c: Contact, e: RawPointerEvent): boolean {
    let first: Contact | null = null;
    for (const o of contacts.values()) {
      if (o === c || o.type !== 'touch' || o.route === 'ignored') continue;
      if (first !== null) return false;
      first = o;
    }
    if (first === null || (first.route !== 'tool' && first.route !== 'claim')) return false;
    if (e.t - first.startT > host.config().handoverMs) return true;
    const tgt = target(first);
    const p = endPointer(first, e.t);
    first.route = 'gesture';
    first.tool = null;
    first.claim = null;
    if (tgt !== null)
      safely('palm cancel', () => {
        tgt.onPointerCancel(p, 'palm');
      });
    // The first finger keeps its token; it enters the gesture at its start point and time (tap slop and arrival).
    gestureContacts.set(first.id, {
      id: first.id,
      x: first.startX,
      y: first.startY,
      t: first.startT,
    });
    c.route = 'gesture';
    tokens.acquire(c.id);
    gestureContacts.set(c.id, { id: c.id, x: e.x, y: e.y, t: e.t });
    stepGesture({ kind: 'down', id: c.id, t: e.t, contacts: gestureList() });
    // The provisional stroke's travel counts against the tap slop, and a pan starts from here (no camera jump).
    if (first.lastX !== first.startX || first.lastY !== first.startY) {
      gestureContacts.set(first.id, {
        id: first.id,
        x: first.lastX,
        y: first.lastY,
        t: first.lastT,
      });
      stepGesture({ kind: 'move', t: e.t, contacts: gestureList() });
    }
    return true;
  }

  /** Replay order of held events that share one timestamp: landings, then moves, then lifts. */
  const heldRank: Readonly<Record<RawPointerKind, number>> = {
    down: 0,
    move: 1,
    hover: 1,
    leave: 1,
    up: 2,
    cancel: 2,
  };

  /** Takes the next event to replay off `queues` (one per held finger, each in its arrival order). */
  function shiftEarliest(queues: readonly RawPointerEvent[][]): RawPointerEvent | undefined {
    let pick: RawPointerEvent[] | undefined;
    for (const q of queues) {
      const head = q[0];
      const best = pick?.[0];
      if (head === undefined) continue;
      if (
        best === undefined ||
        head.t < best.t ||
        (head.t === best.t && heldRank[head.kind] < heldRank[best.kind])
      )
        pick = q;
    }
    return pick?.shift();
  }

  /**
   * Replays several held touches merged in one timestamp order (fingers that land together stay together). Each
   * finger's events keep their arrival order. Events of different fingers that share a timestamp (WebKit's event clock
   * steps by 1 ms, so one touch frame can carry one value) replay landings first, then moves, then lifts, so a fast
   * 2-finger tap is never split into two 1-finger taps.
   */
  function releaseHeld(pointerIds: readonly number[]): void {
    const queues: RawPointerEvent[][] = [];
    for (const id of pointerIds) {
      const c = contacts.get(id);
      if (c?.route !== 'held' || c.held === null) continue;
      queues.push([...c.held]);
      tokens.release(id);
      untrack(id);
    }
    for (let e = shiftEarliest(queues); e !== undefined; e = shiftEarliest(queues)) handle(e, true);
  }

  /**
   * A held touch the system cancelled (B12-fix ruling 2): its buffer is dropped with no replay, so it never reaches a
   * tool, an interceptor or the recogniser; its token is released and the contact forgotten. Not a palm.
   */
  function discardHeld(pointerId: number): void {
    const c = contacts.get(pointerId);
    if (c?.route !== 'held') return;
    c.held = null;
    c.route = 'ignored';
    tokens.release(pointerId);
    untrack(pointerId);
  }

  /** A `touchstart` whose new touch lands in the shield's Safari-tab edge band. */
  function edgeTouchStart(te: TouchEvent): boolean {
    if (palm === null) return false;
    // A script-made `touchstart` may carry no `changedTouches` (a browser without touch constructors): no edge touch.
    const list = (te as Partial<Pick<TouchEvent, 'changedTouches'>>).changedTouches;
    if (list === undefined) return false;
    for (let i = 0; i < list.length; i += 1) {
      const touch = list.item(i);
      if (touch !== null && palm.edgeGuarded?.(touch.clientX) === true) return true;
    }
    return false;
  }

  /** A canvas text box has focus (any target). */
  function textBoxFocused(): boolean {
    const active = viewport.ownerDocument.activeElement;
    return (
      active?.getAttribute('contenteditable') === 'true' &&
      viewport.contains(active) &&
      active.closest('.text-layer') !== null
    );
  }
  // endregion B12

  function endAll(): void {
    const t = eventNow();
    for (const c of [...contacts.values()]) endContact(c, 'lifecycle', t);
    controls.endAll();
    editableIds.clear();
    editableTouches.clear();
    syncWindowListeners();
    // region B12 (the shield forgets contacts that ended without their events)
    palm?.reset?.();
    // endregion B12
  }

  return {
    heldPageId() {
      for (const c of contacts.values()) if (c.holds && c.pageId !== '') return c.pageId;
      return undefined;
    },
    reclassifyAsPalm,
    setSpacePanActive(active) {
      spacePan = active;
    },
    inject(event) {
      routeTimedMove(event, performance.now());
    },
    endAll,
    get liveTokens() {
      return tokens.live;
    },
    get penDown() {
      return penDownCount > 0;
    },
    // region B12 (touch details, INK-9)
    contacts() {
      return Array.from(contacts.values(), (c) => ({
        id: c.id,
        type: c.type,
        // A canvas control contact (HF7) is one no tool wanted.
        route: c.route === 'control' ? 'ignored' : c.route,
        startT: c.startT,
      }));
    },
    // endregion B12
    destroy() {
      if (destroyed) return;
      endAll();
      destroyed = true;
      syncWindowListeners();
      for (const off of listeners.splice(0)) off();
      palmUnsub?.();
      tokens.releaseAll();
      penActiveTimer?.();
      penActiveTimer = null;
      host.setPenActive(false);
      gestureContacts.clear();
      gestureState = recognizer.initial();
    },
  };
}
