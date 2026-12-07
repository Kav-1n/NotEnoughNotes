/**
 * Input router (ADR-0006 §1–§3; B1b items 6–9).
 *
 * Listens on `.viewport` for pointer events plus `lostpointercapture`, normalises each into a `RawPointerEvent`
 * (client coordinates, coalesced samples with the `[event]` fallback, predicted samples capped by config) and routes
 * every contact: palm shield first (when B12 installed one), then the selection interceptor, then the active tool or
 * the gesture recogniser. Nothing here reads layout: client → page conversion goes through the host, which caches the
 * viewport rect from a `ResizeObserver`.
 *
 * Contact ends (ADR-0006 §2, B1b item 8): `pointerup` commits; `pointercancel` (reason `system`) and the lifecycle
 * exits `blur`, hidden, `lostpointercapture` and `destroy()` (reason `lifecycle`) discard a stroke shorter than
 * `cancelShortMs` or one that started within `cornerPt` of a bottom screen corner (`onPointerCancel`) and commit any
 * other (`onPointerUp`), so visible ink is never silently dropped. Palm reclassification always rolls back
 * (`onPointerCancel(p, 'palm')`). Every tool or claim contact holds one scheduler contact token, released exactly once.
 */
import type { PointerReading, PointerType } from '@/ink';
import type { Clock, TimerCancel } from '@/lib/clock';
import { scheduleClockTimer } from '@/lib/clock';
import type { Point, Unsubscribe } from '@/lib/pure/geometry';
import type { PageAt, PointerClaim, PointerInterceptor, Tool, ToolPointer } from '../types';
import { WHEEL_ZOOM_FACTOR } from '../camera/constants';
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
}

export interface RouterCaps {
  readonly coalescedEvents: boolean;
  readonly predictedEvents: boolean;
  readonly twistSeen: boolean;
}

export interface RouterHost {
  tool(): Tool | null;
  interceptor(): PointerInterceptor | null;
  /** The page owning a contact that starts at this client point: the page under it, else the nearest one. */
  ownerAt(clientX: number, clientY: number): PageAt | null;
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
  /** Receives `blur`. */
  readonly window: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  readonly onVisibility: (cb: (state: 'visible' | 'hidden') => void) => Unsubscribe;
  readonly clock: Clock;
  readonly host: RouterHost;
  readonly recognizer: GestureRecognizer;
  readonly palm: PalmShield | null;
}

export interface Router {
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
  destroy(): void;
}

// ---------------------------------------------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------------------------------------------

type Route = 'tool' | 'claim' | 'gesture' | 'pan' | 'ignored' | 'held';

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
  /** Pen/mouse contacts captured on the viewport. */
  captured: boolean;
}

const LINE_PX = 16;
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
  let penSeen = false;
  let penActiveTimer: TimerCancel | null = null;
  let spacePan = false;
  let destroyed = false;
  let gestureScale = 1;
  const listeners: Unsubscribe[] = [];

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

  function release(c: Contact): void {
    contacts.delete(c.id);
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
      case 'claimTool': {
        const c = contacts.get(effect.id);
        if (c?.route !== 'gesture') return;
        gestureContacts.delete(c.id);
        const tool = host.tool();
        if (tool === null) {
          c.route = 'ignored';
          return;
        }
        c.route = 'tool';
        c.tool = tool;
        tokens.acquire(c.id);
        const p = endPointer(c, t);
        c.last = p;
        safely('pointer down', () => {
          tool.onPointerDown(p);
        });
        return;
      }
    }
  }

  function gestureList(): GestureContact[] {
    return [...gestureContacts.values()];
  }

  function endGestureContact(c: Contact, kind: 'up' | 'cancel', t: number): void {
    contacts.delete(c.id);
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

  function onDown(e: RawPointerEvent): Contact | null {
    const stale = contacts.get(e.pointerId);
    if (stale !== undefined) endContact(stale, 'lifecycle', e.t);
    const owner = host.ownerAt(e.x, e.y);
    const c: Contact = {
      id: e.pointerId,
      type: e.pointerType,
      route: 'ignored',
      pageId: owner?.pageId ?? '',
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
      captured: false,
    };
    contacts.set(c.id, c);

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

    if (e.pointerType === 'touch') {
      if (penDownCount > 0 || e.t < penBusyUntil) return c; // pen lockout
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
            c.route = 'claim';
            c.claim = claim;
            tokens.acquire(c.id);
            return c;
          }
        }
      }
      c.route = 'gesture';
      gestureContacts.set(c.id, { id: c.id, x: e.x, y: e.y, t: e.t });
      stepGesture({ kind: 'down', id: c.id, t: e.t, contacts: gestureList() });
      return c;
    }

    // Pen and mouse.
    const middle = e.pointerType === 'mouse' && e.button === 1;
    const left = e.pointerType === 'pen' || e.button === 0;
    if (middle || (left && spacePan)) {
      c.route = 'pan';
      host.camera.begin(e.t);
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
      case 'ignored':
      case 'held':
        return;
    }
  }

  function onUp(e: RawPointerEvent, c: Contact): void {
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
      case 'ignored':
      case 'held':
        release(c);
        noteEnd(c, e.t);
        return;
    }
  }

  /** Ends a contact for a cancel or lifecycle exit. */
  function endContact(c: Contact, reason: 'system' | 'lifecycle', t: number): void {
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
      captured: false,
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

  /** Routes one event. `fromHold`: a replay of an event the palm shield held (already seen by it). */
  function handle(e: RawPointerEvent, fromHold: boolean): Contact | null {
    if (destroyed) return null;
    const existing = contacts.get(e.pointerId);
    if (palm !== null && !fromHold) {
      let verdict: 'pass' | 'hold' | 'reject' = 'pass';
      try {
        verdict = palm.see(palmEvent(e));
      } catch (error) {
        console.error('[engine] palm shield failed', error);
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
          return c;
        }
      }
    }
    switch (e.kind) {
      case 'down':
        return onDown(e);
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
      captured: false,
    };
    contacts.set(c.id, c);
    return c;
  }

  // --- palm hooks --------------------------------------------------------------------------------------------

  function reclassifyAsPalm(pointerId: number): void {
    const c = contacts.get(pointerId);
    if (c === undefined) return;
    const t = host.now();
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
        stepGesture({ kind: 'cancel', id: c.id, t, contacts: gestureList() });
        return;
      case 'held':
        c.held = null;
        c.route = 'ignored';
        return;
      case 'pan':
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
            contacts.delete(pointerId);
            for (const e of buffered) handle(e, true);
          },
          reject(pointerId) {
            const c = contacts.get(pointerId);
            if (c?.route !== 'held') return;
            const ended = c.held?.some((e) => e.kind === 'up' || e.kind === 'cancel') ?? false;
            c.held = null;
            c.route = 'ignored';
            if (ended) contacts.delete(pointerId);
          },
          reclassifyAsPalm,
          rollbackCamera(sinceT) {
            host.camera.rollback(sinceT);
          },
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

  function touchCount(): number {
    let n = 0;
    for (const c of contacts.values()) if (c.type === 'touch') n += 1;
    return n;
  }

  listen('pointerdown', (e) => {
    const type = asPointerType(e.pointerType);
    if (type === null || !host.isCanvasTarget(e.target)) return;
    const editable = (type !== 'touch' || touchCount() === 0) && inFocusedEditable(e.target);
    if (editable) {
      editableIds.add(e.pointerId);
      return;
    }
    const raw = normalizePointerEvent(e, 'down', host.caps, host.config());
    if (raw === null) return;
    host.tap?.(raw);
    const c = handle(raw, false);
    if (type !== 'touch') e.preventDefault();
    if (c !== null && type !== 'touch' && c.route !== 'ignored' && c.route !== 'held') {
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
    if (editableIds.has(e.pointerId)) return;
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
    if (editableIds.delete(e.pointerId)) return;
    const raw = normalizePointerEvent(e, 'up', host.caps, host.config());
    if (raw === null) return;
    host.tap?.(raw);
    handle(raw, false);
  });

  listen('pointercancel', (e) => {
    if (editableIds.delete(e.pointerId)) return;
    const raw = normalizePointerEvent(e, 'cancel', host.caps, host.config());
    if (raw === null) return;
    host.tap?.(raw);
    handle(raw, false);
  });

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
    if (te.touches.length === 1 && inFocusedEditable(e.target)) return;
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
    if (e.type !== 'gesturechange' || touchCount() > 0) return;
    const scale = typeof ge.scale === 'number' && ge.scale > 0 ? ge.scale : 1;
    const factor = scale / gestureScale;
    gestureScale = scale;
    if (factor !== 1) host.camera.zoomAt(factor, ge.clientX ?? 0, ge.clientY ?? 0);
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
        host.camera.zoomAt(Math.exp(-dy * WHEEL_ZOOM_FACTOR), e.clientX, e.clientY);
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
  // endregion B12

  function endAll(): void {
    const t = host.now();
    for (const c of [...contacts.values()]) endContact(c, 'lifecycle', t);
    editableIds.clear();
  }

  return {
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
    destroy() {
      if (destroyed) return;
      endAll();
      destroyed = true;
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
