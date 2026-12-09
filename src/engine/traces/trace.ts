/**
 * Input traces (`.nentrace.json`, ADR-0007 §9; B1b item 22). A trace is the router's normalised event stream with
 * positions relative to the `.viewport` top-left (CSS px) and times relative to the first event, plus the viewport
 * it was recorded in. P1's diagnostics HUD exports traces from a real iPad; the harness, E2E and `npm run bench`
 * replay them through `router.inject`, so a replay exercises the same path as live input after normalisation.
 * While diagnostics are on, the recorder also keeps the last 60 s in a memory-only ring (Q1, R8), which the HUD's
 * Export ink trace downloads through `recent()`.
 */
import type { PointerType } from '@/ink';
import type { RawPointerEvent, RawPointerKind, RawReading } from '../input/router';

export const TRACE_FORMAT = 'nentrace';
export const TRACE_VERSION = 1;

/** The view a trace was recorded in. */
export interface TraceViewport {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly zoom: number;
  readonly fitWidth: boolean;
  /** Page and page-local top of the camera when recording started. */
  readonly pageId: string | null;
  readonly topPt: number;
}

/** One reading: x/y in CSS px from the viewport's top-left, t in ms from the trace start. */
export interface TraceReading {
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

export interface TraceEvent {
  readonly kind: RawPointerKind;
  readonly pointerId: number;
  readonly pointerType: PointerType;
  readonly button: number;
  readonly buttons: number;
  readonly t: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly pressure: number;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly samples: readonly TraceReading[];
  readonly predicted: readonly TraceReading[];
}

export interface NenTrace {
  readonly format: typeof TRACE_FORMAT;
  readonly version: typeof TRACE_VERSION;
  /** ISO time the recording started. */
  readonly recordedAt: string;
  readonly userAgent: string;
  readonly viewport: TraceViewport;
  readonly events: readonly TraceEvent[];
}

export interface TraceOrigin {
  /** Viewport top-left in client CSS px. */
  readonly left: number;
  readonly top: number;
  /** Time base (ms). */
  readonly t0: number;
}

function shiftReading(
  r: RawReading | TraceReading,
  dx: number,
  dy: number,
  dt: number,
): TraceReading {
  const out: {
    x: number;
    y: number;
    t: number;
    pressure: number;
    tiltX: number;
    tiltY: number;
    twist: number;
    altitudeAngle?: number;
    azimuthAngle?: number;
    buttons: number;
  } = {
    x: r.x + dx,
    y: r.y + dy,
    t: r.t + dt,
    pressure: r.pressure,
    tiltX: r.tiltX,
    tiltY: r.tiltY,
    twist: r.twist,
    buttons: r.buttons,
  };
  if (r.altitudeAngle !== undefined) out.altitudeAngle = r.altitudeAngle;
  if (r.azimuthAngle !== undefined) out.azimuthAngle = r.azimuthAngle;
  return out;
}

function shiftEvent(
  e: RawPointerEvent | TraceEvent,
  dx: number,
  dy: number,
  dt: number,
): TraceEvent {
  return {
    kind: e.kind,
    pointerId: e.pointerId,
    pointerType: e.pointerType,
    button: e.button,
    buttons: e.buttons,
    t: e.t + dt,
    x: e.x + dx,
    y: e.y + dy,
    width: e.width,
    height: e.height,
    pressure: e.pressure,
    shiftKey: e.shiftKey,
    altKey: e.altKey,
    samples: e.samples.map((r) => shiftReading(r, dx, dy, dt)),
    predicted: e.predicted.map((r) => shiftReading(r, dx, dy, dt)),
  };
}

/** Converts a live event into a trace event (viewport-relative, rebased time). */
export function toTraceEvent(e: RawPointerEvent, origin: TraceOrigin): TraceEvent {
  return shiftEvent(e, -origin.left, -origin.top, -origin.t0);
}

/** Converts a trace event back into a live event for a viewport at `origin`. */
export function fromTraceEvent(e: TraceEvent, origin: TraceOrigin): RawPointerEvent {
  return shiftEvent(e, origin.left, origin.top, origin.t0);
}

export interface TraceRecorder {
  readonly recording: boolean;
  /** Router tap: records `e` while recording, and keeps it in the rolling ring while diagnostics are on. */
  tap(e: RawPointerEvent): void;
  start(): void;
  /** Stops and returns the trace (`null` when not recording). */
  stop(): NenTrace | null;
  /**
   * The rolling ring (Q1, R8) as a trace: the last `TRACE_RING_MS` of router events taken while diagnostics were on.
   * Each pointer starts at its first retained `down`, so a replay never starts mid-stroke; the header carries the
   * viewport at the first returned event and the wall time of that event. Empty (0 events) when nothing is held.
   */
  recent(): NenTrace;
  /** Turns the rolling ring on (the default) or off; off drops what it holds (the bench's ring-on/off A/B). */
  setRing(on: boolean): void;
  /** Drops the rolling ring (diagnostics turning off); the next event taken while diagnostics are on starts anew. */
  clearRing(): void;
  /** Events the rolling ring holds now (before the 60 s window and the per-pointer `down` rule apply). */
  readonly ringSize: number;
}

export interface TraceRecorderDeps {
  /** Off unless diagnostics are enabled (B1b item 22). */
  enabled(): boolean;
  origin(): { readonly left: number; readonly top: number };
  viewport(): TraceViewport;
  now(): number;
  isoNow(): string;
  userAgent(): string;
  /** Hard cap so a forgotten recording cannot grow unbounded. */
  readonly maxEvents?: number;
}

export const TRACE_MAX_EVENTS = 50_000;

/** The rolling ring's window (Q1 §4, R8): the HUD's Export ink trace downloads the last 60 s. */
export const TRACE_RING_MS = 60_000;
/** The ring's hard cap: 60 s of a 120 Hz Pencil plus a few fingers; the oldest event goes first when it is full. */
export const TRACE_RING_MAX_EVENTS = 16_384;

type ViewportOrigin = ReturnType<TraceRecorderDeps['origin']>;

/** One held event: the router's event as it made it, the viewport origin it was taken against, its `down` view. */
interface RingEntry {
  readonly event: RawPointerEvent;
  readonly origin: ViewportOrigin;
  readonly view: TraceViewport | null;
}

/**
 * The rolling ring behind `recent()` (Q1, R8). Parallel slots hold each router event by reference (the router builds
 * a fresh, read-only event per DOM event), the viewport origin it was taken against, and a viewport snapshot at each
 * `down`. Memory only: nothing here is persisted, synced or uploaded. Slots are allocated on the first event and
 * released by `clear()`; events older than `TRACE_RING_MS` before the newest one are released as new ones arrive.
 */
interface TraceRing {
  readonly size: number;
  push(e: RawPointerEvent, origin: ViewportOrigin, view: TraceViewport | null): void;
  /** The `k`-th held entry from the oldest (`0 <= k < size`). */
  at(k: number): RingEntry | null;
  clear(): void;
}

function createTraceRing(capacity: number): TraceRing {
  let events: (RawPointerEvent | null)[] | null = null;
  let origins: (ViewportOrigin | null)[] = [];
  let views: (TraceViewport | null)[] = [];
  let head = 0;
  let size = 0;

  const slot = (k: number): number => (head + k) % capacity;

  return {
    get size() {
      return size;
    },
    push(e, origin, view) {
      if (events === null) {
        events = new Array<RawPointerEvent | null>(capacity).fill(null);
        origins = new Array<ViewportOrigin | null>(capacity).fill(null);
        views = new Array<TraceViewport | null>(capacity).fill(null);
      }
      const from = e.t - TRACE_RING_MS;
      while (size > 0) {
        const oldest = events[head];
        if (oldest === null || oldest === undefined || oldest.t >= from) break;
        events[head] = null;
        origins[head] = null;
        views[head] = null;
        head = (head + 1) % capacity;
        size -= 1;
      }
      const i = slot(size);
      events[i] = e;
      origins[i] = origin;
      views[i] = view;
      if (size < capacity) size += 1;
      else head = (head + 1) % capacity;
    },
    at(k) {
      if (events === null || k < 0 || k >= size) return null;
      const i = slot(k);
      const event = events[i] ?? null;
      const origin = origins[i] ?? null;
      return event === null || origin === null ? null : { event, origin, view: views[i] ?? null };
    },
    clear() {
      events = null;
      origins = [];
      views = [];
      head = 0;
      size = 0;
    },
  };
}

/**
 * The ring's entries as a trace that replays cleanly: the last `TRACE_RING_MS` before the newest entry, each pointer
 * from its first retained `down` (so a replay never starts mid-stroke and a pointer that only hovered is left out),
 * positions against the origin each event was taken against, times from the first returned event.
 */
function ringEvents(ring: TraceRing): {
  events: TraceEvent[];
  view: TraceViewport | null;
  t0: number;
} {
  const events: TraceEvent[] = [];
  const newest = ring.at(ring.size - 1);
  if (newest === null) return { events, view: null, t0: 0 };
  const from = newest.event.t - TRACE_RING_MS;
  const started = new Set<number>();
  let view: TraceViewport | null = null;
  let t0 = 0;
  for (let k = 0; k < ring.size; k += 1) {
    const entry = ring.at(k);
    if (entry === null) continue;
    const { event: e, origin } = entry;
    if (e.t < from) continue;
    if (e.kind === 'down') started.add(e.pointerId);
    else if (!started.has(e.pointerId)) continue;
    if (events.length === 0) {
      // The first returned event is always a `down`, so its snapshot is the viewport the replay starts in.
      view = entry.view;
      t0 = e.t;
    }
    events.push(toTraceEvent(e, { left: origin.left, top: origin.top, t0 }));
  }
  return { events, view, t0 };
}

export function createTraceRecorder(deps: TraceRecorderDeps): TraceRecorder {
  let events: TraceEvent[] | null = null;
  let origin: TraceOrigin = { left: 0, top: 0, t0: 0 };
  let header: Pick<NenTrace, 'recordedAt' | 'userAgent' | 'viewport'> | null = null;
  const max = deps.maxEvents ?? TRACE_MAX_EVENTS;
  const ring = createTraceRing(TRACE_RING_MAX_EVENTS);
  let ringOn = true;

  /** Wall time of the monotonic instant `t`, from the clock pair the recorder was given. */
  function isoAt(t: number): string {
    const iso = deps.isoNow();
    const wall = Date.parse(iso) - (deps.now() - t);
    return Number.isFinite(wall) ? new Date(wall).toISOString() : iso;
  }

  return {
    get recording() {
      return events !== null;
    },
    get ringSize() {
      return ring.size;
    },
    tap(e: RawPointerEvent): void {
      if (events !== null && events.length < max) {
        if (events.length === 0) origin = { ...deps.origin(), t0: e.t };
        events.push(toTraceEvent(e, origin));
      }
      // Zero cost while diagnostics are off: one boolean check, no reads of `e`, no allocation.
      if (!deps.enabled()) {
        if (ring.size !== 0) ring.clear();
        return;
      }
      if (!ringOn) return;
      ring.push(e, deps.origin(), e.kind === 'down' ? deps.viewport() : null);
    },
    recent(): NenTrace {
      // The ring never outlives diagnostics, even when no event arrived since they turned off.
      if (!deps.enabled()) ring.clear();
      const { events: out, view, t0 } = ringEvents(ring);
      return {
        format: TRACE_FORMAT,
        version: TRACE_VERSION,
        recordedAt: out.length === 0 ? deps.isoNow() : isoAt(t0),
        userAgent: deps.userAgent(),
        viewport: view ?? deps.viewport(),
        events: out,
      };
    },
    setRing(on: boolean): void {
      ringOn = on;
      if (!on) ring.clear();
    },
    clearRing(): void {
      ring.clear();
    },
    start(): void {
      if (!deps.enabled()) return;
      events = [];
      header = {
        recordedAt: deps.isoNow(),
        userAgent: deps.userAgent(),
        viewport: deps.viewport(),
      };
      origin = { ...deps.origin(), t0: deps.now() };
    },
    stop(): NenTrace | null {
      if (events === null || header === null) return null;
      const trace: NenTrace = { format: TRACE_FORMAT, version: TRACE_VERSION, ...header, events };
      events = null;
      header = null;
      return trace;
    },
  };
}

/** Validates parsed JSON as a trace (throws with a reason). */
export function parseTrace(json: unknown): NenTrace {
  if (typeof json !== 'object' || json === null) throw new Error('trace: not an object');
  const t = json as Partial<NenTrace>;
  if (t.format !== TRACE_FORMAT) throw new Error('trace: wrong format');
  if (t.version !== TRACE_VERSION)
    throw new Error(`trace: unsupported version ${String(t.version)}`);
  if (!Array.isArray(t.events)) throw new Error('trace: events missing');
  if (typeof t.viewport !== 'object') throw new Error('trace: viewport missing');
  for (const e of t.events as unknown[]) {
    const ev = e as Partial<TraceEvent> | null;
    if (
      ev === null ||
      typeof ev.kind !== 'string' ||
      typeof ev.pointerId !== 'number' ||
      typeof ev.x !== 'number' ||
      typeof ev.y !== 'number' ||
      typeof ev.t !== 'number' ||
      !Array.isArray(ev.samples)
    ) {
      throw new Error('trace: malformed event');
    }
  }
  return t as NenTrace;
}

export interface ReplayOptions {
  /** Viewport top-left now (client CSS px) and the time base to replay from. */
  readonly origin: TraceOrigin;
  /** Called per event (e.g. `router.inject`). */
  inject(e: RawPointerEvent): void;
  /**
   * When given, events are paced on real time through this wait (resolves after `ms`); otherwise they are injected
   * back to back (benchmarks measure JS cost without waiting).
   */
  readonly wait?: (ms: number) => Promise<void>;
}

/** Replays a trace; resolves with the number of events injected. */
export async function replayTrace(trace: NenTrace, options: ReplayOptions): Promise<number> {
  let previous: number | null = null;
  for (const e of trace.events) {
    if (options.wait !== undefined && previous !== null && e.t > previous)
      await options.wait(e.t - previous);
    previous = e.t;
    options.inject(fromTraceEvent(e, options.origin));
  }
  return trace.events.length;
}
