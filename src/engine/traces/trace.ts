/**
 * Input traces (`.nentrace.json`, ADR-0007 §9; B1b item 22). A trace is the router's normalised event stream with
 * positions relative to the `.viewport` top-left (CSS px) and times relative to the first event, plus the viewport
 * it was recorded in. P1's diagnostics HUD exports traces from a real iPad; the harness, E2E and `npm run bench`
 * replay them through `router.inject`, so a replay exercises the same path as live input after normalisation.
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
  /** Router tap: records `e` while recording. */
  tap(e: RawPointerEvent): void;
  start(): void;
  /** Stops and returns the trace (`null` when not recording). */
  stop(): NenTrace | null;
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

export function createTraceRecorder(deps: TraceRecorderDeps): TraceRecorder {
  let events: TraceEvent[] | null = null;
  let origin: TraceOrigin = { left: 0, top: 0, t0: 0 };
  let header: Pick<NenTrace, 'recordedAt' | 'userAgent' | 'viewport'> | null = null;
  const max = deps.maxEvents ?? TRACE_MAX_EVENTS;
  return {
    get recording() {
      return events !== null;
    },
    tap(e: RawPointerEvent): void {
      if (events === null || events.length >= max) return;
      if (events.length === 0) origin = { ...deps.origin(), t0: e.t };
      events.push(toTraceEvent(e, origin));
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
