/**
 * The live outline builder (B1a §3): wet ink for one stroke. It snaps readings to the codec
 * grid on ingest, stores them in pooled buffers, and runs the same core as `outlineStroke`,
 * so `finish().outline` equals `outlineStroke(decodeStroke(encodeStroke(stroke)))` bit for
 * bit (E1).
 */
import { invariant } from '@/lib/pure/assert';
import { union, type Rect } from '@/lib/pure/geometry';
import {
  coreAdd,
  coreCommit,
  coreRender,
  coreRestore,
  coreSnapshot,
  createCore,
  type CoreRender,
  type InkCore,
} from './core';
import { canRender } from './pens';
import { INK_ALGORITHM_VERSION, renderOutline, vertexBounds, type Outline } from './outline';
import {
  HALF_PI,
  clampPosition,
  dequantAltitude,
  dequantAngle,
  dequantPressure,
  dequantTime,
  quantAltitude,
  quantAngle,
  quantPressure,
  quantTime,
  snapNib,
  snapPos,
} from './quant';
import {
  createSamplePool,
  pressureSource,
  reserveSample,
  toSample,
  type PointerReading,
  type PointerType,
  type PressureSource,
  type Sample,
  type SampleBuffer,
  type SamplePool,
} from './sample';
import { assertValidStroke, isValidAudio, isValidHlc } from './stroke';
import type { AudioRef, HlcStamp, SampleColumns, StrokeData, StrokeStyle, ToolCode } from './types';
// region C6
import { pointRadius } from './core';
import type { DashStream } from './dash';
import { dashKit } from './dashKit';
import { isDashable, lineStyleOf } from './lineStyle';
// endregion C6

/** Builder options. `twistSeen` is `PlatformBridge.caps.twistSeen` (ADR-0006 §8). */
export interface OutlineBuilderOptions {
  readonly tool: ToolCode;
  readonly style: StrokeStyle;
  readonly pointerType: PointerType;
  readonly twistSeen: boolean;
  readonly pool?: SamplePool;
}

/** What `finish` needs from the caller: the HLC stamp and, while recording, the audio reference. */
export interface FinishOptions {
  readonly createdAt: HlcStamp;
  readonly audio?: AudioRef;
}

/** The committed stroke and its outline. */
export interface FinishedStroke {
  readonly stroke: StrokeData;
  readonly outline: Outline;
}

/** Wet ink for one stroke. */
export interface OutlineBuilder {
  /** Adds coalesced readings (readings with a non-finite x, y or t are dropped). */
  push(readings: readonly PointerReading[]): void;
  /** The outline with a predicted tail. Stores nothing and changes nothing (INK-2). */
  peek(predicted: readonly PointerReading[]): Outline;
  /** The outline of the stored samples. */
  current(): Outline;
  /**
   * The union of outline changes since the previous call (`null` when nothing changed),
   * relative to the latest outline `current()` or `peek()` returned, or the current one.
   * The engine adds 1 device px.
   */
  dirtyBounds(): Rect | null;
  /** Ends the stroke. Needs at least one stored sample; the builder is unusable afterwards. */
  finish(options: FinishOptions): FinishedStroke;
  /** Samples stored so far. */
  readonly sampleCount: number;
  /** The stroke's pressure source (`'pending'` until a pen's first readings decide). */
  readonly pressureSource: PressureSource;
}

interface DirtyState {
  readonly points: Float64Array;
  readonly full: boolean;
  readonly committedLeft: number;
  readonly committedRight: number;
  readonly fullBounds: Rect | null;
  readonly volatileBounds: Rect | null;
  /** Pencil hole quads and how many lead ones are settled (`CoreRender`). */
  readonly holes: Float64Array;
  readonly finalHoles: number;
}

function unionNullable(a: Rect | null, b: Rect | null): Rect | null {
  if (a === null) return b;
  if (b === null) return a;
  return union(a, b);
}

function sameArray(a: Float64Array, b: Float64Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

/** Index range of the vertices that may still change: the provisional sides (plus two
 * committed vertices whose curves touch them) and the end cap. */
function volatileRange(r: CoreRender, fromLeft: number, fromRight: number): [number, number] {
  return [Math.max(0, fromLeft - 2), r.left + r.endCap + r.right - Math.max(0, fromRight - 2)];
}

function dirtyState(r: CoreRender): DirtyState {
  const fullBounds = vertexBounds(r.points, 0, r.points.length / 2);
  const [from, to] = volatileRange(r, r.committedLeft, r.committedRight);
  return {
    points: r.points,
    full: r.full,
    committedLeft: r.committedLeft,
    committedRight: r.committedRight,
    fullBounds,
    volatileBounds: r.full ? fullBounds : vertexBounds(r.points, from, to),
    holes: r.holes,
    finalHoles: r.finalHoles,
  };
}

/** Bounds of the hole quads from hole `from` on (4 vertices each), or null. */
function holeBounds(holes: Float64Array, from: number): Rect | null {
  return vertexBounds(holes, from * 4, holes.length / 2);
}

const EMPTY_RENDER: CoreRender = Object.freeze({
  points: new Float64Array(0),
  full: true,
  committedLeft: 0,
  committedRight: 0,
  left: 0,
  right: 0,
  endCap: 0,
  holes: new Float64Array(0),
  finalHoles: 0,
});

function normaliseStyle(style: StrokeStyle): StrokeStyle {
  return {
    color: style.color.toUpperCase(),
    width: Math.fround(style.width),
    stabiliser: style.stabiliser,
    dashed: style.dashed,
    nibAngle: snapNib(style.nibAngle),
    // region C6a
    // Copied as given: `createOutlineBuilder`'s `assertValidStroke` accepts only `true` or absent.
    ...(style.filled === undefined ? {} : { filled: style.filled }),
    ...(style.dotted === undefined ? {} : { dotted: style.dotted }),
    // endregion C6a
  };
}

/** Starts a stroke. */
export function createOutlineBuilder(options: OutlineBuilderOptions): OutlineBuilder {
  const { tool, pointerType } = options;
  const style = normaliseStyle(options.style);
  // Validates tool and style up front (the probe stroke has one dummy sample).
  assertValidStroke({
    tool,
    style,
    algorithmVersion: INK_ALGORITHM_VERSION,
    createdAt: { ms: 0, counter: 0 },
    pressureMode: 'none',
    samples: { x: Float64Array.of(0), y: Float64Array.of(0), t: Float64Array.of(0) },
  });
  const isPen = pointerType === 'pen';
  const pool = options.pool ?? createSamplePool();
  const buf: SampleBuffer = pool.acquire();
  const probe: Pick<PointerReading, 'pressure' | 'buttons'>[] = [];
  let source: PressureSource = pressureSource(pointerType, probe);
  let twistOn = isPen && options.twistSeen;
  let hasAngles = false;
  let t0 = 0;
  let lastTq = 0;
  let prevP = 0;
  let prevAlt = HALF_PI;
  let prevAz = 0;
  let prevTw = 0;
  let core: InkCore | null = null;
  let cached: CoreRender | null = null;
  let shown: CoreRender | null = null;
  let reported: DirtyState | null = null;
  let rebuilt = false;
  let finished = false;
  // region C6
  // A dashed or dotted ballpoint or fineliner streams its pattern (C6 item 7): no solid outline is rendered, except
  // while a dashed stroke fits in its first dash, which draws solid as `dashOutline` does (a dashed tap is the dot).
  // Until the dash kit loads (C6 split) such a stroke streams and finishes solid; the engine redraws it dashed then.
  const lineStyle = isDashable(tool) ? lineStyleOf({ tool, style }) : 'solid';
  const kitAtStart = lineStyle === 'solid' ? null : dashKit();
  const stream: DashStream | null =
    kitAtStart === null ? null : kitAtStart.createDashStream(style.width, lineStyle === 'dotted');
  let streamCore: InkCore | null = null;
  let streamedSamples = -1;
  // The bounds of the solid frame on show while the stroke fits in its first dash, and changes not yet reported.
  let solidShown: Rect | null = null;
  let solidDirty: Rect | null = null;
  const NO_OUTLINE: Outline = { points: new Float64Array(0), contours: new Uint32Array(0) };

  function grow(a: Rect | null, b: Rect | null): Rect | null {
    return a === null ? b : b === null ? a : union(a, b);
  }

  function solidOrDash(
    dash: DashStream,
    c: InkCore,
    realK: number,
    radius: (k: number) => number,
  ): Outline {
    if (dash.allInk(c.K > 0 ? (c.krun[c.K - 1] ?? 0) : 0)) {
      // Leaving the pattern: `reset` reports every contour it showed.
      if (solidShown === null) dash.reset();
      const out = renderOutline(tool, coreRender(c));
      const b = vertexBounds(out.points, 0, out.points.length / 2);
      solidDirty = grow(solidDirty, grow(solidShown, b));
      solidShown = b;
      return out;
    }
    solidDirty = grow(solidDirty, solidShown);
    solidShown = null;
    return dash.frame(c, realK, radius);
  }

  function dashFrame(dash: DashStream, predicted: readonly PointerReading[]): Outline {
    if (core === null) {
      return NO_OUTLINE;
    }
    const c = core;
    if (c !== streamCore) {
      dash.reset();
      streamCore = c;
    }
    streamedSamples = buf.length;
    const realK = c.K;
    const radius = (k: number): number => pointRadius(c, k);
    if (predicted.length === 0) {
      return solidOrDash(dash, c, realK, radius);
    }
    const snap = coreSnapshot(c);
    c.commitsEnabled = false;
    for (const r of predicted) {
      const s = toSample(r);
      if (s !== null) {
        const [x, y, t, p, alt, az, tw] = quantise(s, false);
        coreAdd(c, x, y, Math.max(t, c.lastT), p, alt, az, tw);
      }
    }
    const out = solidOrDash(dash, c, realK, radius);
    coreRestore(c, snap);
    return out;
  }
  // endregion C6

  function newCore(): InkCore {
    const c = createCore({
      tool,
      width: style.width,
      stabiliser: style.stabiliser,
      nibAngle: style.nibAngle,
      pressureMode: source === 'measured' ? 'measured' : 'simulated',
      hasAngles,
      // region C6
      trackSamples: false,
      // endregion C6
    });
    c.commitsEnabled = source !== 'pending';
    return c;
  }

  function feed(c: InkCore, i: number): void {
    coreAdd(
      c,
      buf.x[i] ?? 0,
      buf.y[i] ?? 0,
      buf.t[i] ?? 0,
      buf.pressure[i] ?? 0,
      buf.altitude[i] ?? 0,
      buf.azimuth[i] ?? 0,
      buf.twist[i] ?? 0,
    );
  }

  /** Snaps a sample with the running quantiser state; `commit` updates that state. */
  function quantise(
    s: Sample,
    commit: boolean,
  ): [x: number, y: number, t: number, p: number, alt: number, az: number, tw: number] {
    const tq = Math.max(lastTq, quantTime(s.t - t0));
    const p = dequantPressure(quantPressure(s.pressure ?? prevP));
    const alt = hasAngles ? dequantAltitude(quantAltitude(s.altitude ?? prevAlt)) : 0;
    const az = hasAngles ? dequantAngle(quantAngle(s.azimuth ?? prevAz)) : 0;
    const tw = isPen ? dequantAngle(quantAngle(s.twist ?? prevTw)) : 0;
    if (commit) {
      lastTq = tq;
      prevP = p;
      prevAlt = alt;
      prevAz = az;
      prevTw = tw;
      if (tw !== 0) {
        twistOn = true;
      }
    }
    return [
      snapPos(clampPosition(s.x)),
      snapPos(clampPosition(s.y)),
      dequantTime(tq),
      p,
      alt,
      az,
      tw,
    ];
  }

  function accept(reading: PointerReading): void {
    const s = toSample(reading);
    if (s === null) {
      return;
    }
    if (buf.length === 0) {
      t0 = s.t;
    }
    // A pen turns its angle planes on at the first sample that reports angles; the samples
    // before it are stored vertical (altitude π/2, azimuth 0) and the core is rebuilt.
    const anglesOn = isPen && !hasAngles && s.hasAngles;
    if (anglesOn) {
      hasAngles = true;
      const vertical = dequantAltitude(quantAltitude(HALF_PI));
      for (let j = 0; j < buf.length; j++) {
        buf.altitude[j] = vertical;
        buf.azimuth[j] = 0;
      }
    }
    const before = source;
    if (source === 'pending') {
      probe.push({ pressure: reading.pressure, buttons: reading.buttons });
      source = pressureSource(pointerType, probe);
    }
    const [x, y, t, p, alt, az, tw] = quantise(s, true);
    reserveSample(buf);
    const i = buf.length;
    buf.x[i] = x;
    buf.y[i] = y;
    buf.t[i] = t;
    buf.pressure[i] = p;
    buf.altitude[i] = alt;
    buf.azimuth[i] = az;
    buf.twist[i] = tw;
    buf.length = i + 1;

    if (core === null || anglesOn || (before === 'pending' && source === 'measured')) {
      rebuilt = core !== null;
      core = newCore();
      for (let j = 0; j <= i; j++) {
        feed(core, j);
      }
      return;
    }
    feed(core, i);
    if (before === 'pending' && source === 'simulated') {
      core.commitsEnabled = true;
      coreCommit(core);
    }
  }

  function render(): CoreRender {
    cached ??= core !== null && canRender({ tool }) ? coreRender(core) : EMPTY_RENDER;
    return cached;
  }

  return {
    get sampleCount() {
      return buf.length;
    },
    get pressureSource() {
      return source;
    },
    push(readings) {
      invariant(!finished, 'push after finish');
      for (const r of readings) {
        accept(r);
      }
      cached = null;
      shown = null;
    },
    peek(predicted) {
      invariant(!finished, 'peek after finish');
      // region C6
      if (stream !== null) {
        return dashFrame(stream, predicted);
      }
      // endregion C6
      if (core === null || predicted.length === 0 || !canRender({ tool })) {
        shown = render();
        return renderOutline(tool, shown);
      }
      const c = core;
      const snap = coreSnapshot(c);
      c.commitsEnabled = false;
      for (const r of predicted) {
        const s = toSample(r);
        if (s !== null) {
          const [x, y, t, p, alt, az, tw] = quantise(s, false);
          // Advance the running time maximum locally so predicted times stay monotone.
          coreAdd(c, x, y, Math.max(t, c.lastT), p, alt, az, tw);
        }
      }
      shown = coreRender(c);
      coreRestore(c, snap);
      return renderOutline(tool, shown);
    },
    current() {
      // region C6
      if (stream !== null) {
        return dashFrame(stream, []);
      }
      // endregion C6
      shown = render();
      return renderOutline(tool, shown);
    },
    dirtyBounds() {
      // region C6
      if (stream !== null) {
        if (core !== null && (core !== streamCore || streamedSamples !== buf.length)) {
          dashFrame(stream, []);
        }
        const d = grow(stream.takeDirty(), solidDirty);
        solidDirty = null;
        return d;
      }
      // endregion C6
      const now = shown ?? render();
      const prev = reported;
      if (
        prev !== null &&
        !rebuilt &&
        sameArray(prev.points, now.points) &&
        sameArray(prev.holes, now.holes)
      ) {
        reported = dirtyState(now);
        return null;
      }
      const next = dirtyState(now);
      reported = next;
      if (prev === null) {
        rebuilt = false;
        return next.fullBounds;
      }
      if (rebuilt || prev.full || now.full) {
        rebuilt = false;
        return unionNullable(prev.fullBounds, next.fullBounds);
      }
      const [from, to] = volatileRange(now, prev.committedLeft, prev.committedRight);
      // Settled holes never change; any later hole may appear, move or disappear.
      const holes = unionNullable(
        holeBounds(prev.holes, prev.finalHoles),
        holeBounds(now.holes, prev.finalHoles),
      );
      return unionNullable(
        unionNullable(prev.volatileBounds, vertexBounds(now.points, from, to)),
        holes,
      );
    },
    finish({ createdAt, audio }) {
      invariant(!finished, 'finish called twice');
      invariant(buf.length >= 1, 'finish needs at least one sample');
      invariant(isValidHlc(createdAt), 'createdAt out of range');
      invariant(audio === undefined || isValidAudio(audio), 'bad audio reference');
      if (source === 'pending') {
        source = 'simulated';
      }
      const n = buf.length;
      const samples: SampleColumns = {
        x: buf.x.slice(0, n),
        y: buf.y.slice(0, n),
        t: buf.t.slice(0, n),
        ...(source === 'measured' ? { pressure: buf.pressure.slice(0, n) } : {}),
        ...(hasAngles
          ? { altitude: buf.altitude.slice(0, n), azimuth: buf.azimuth.slice(0, n) }
          : {}),
        ...(twistOn ? { twist: buf.twist.slice(0, n) } : {}),
      };
      const outline = renderOutline(tool, render());
      const stroke: StrokeData = {
        tool,
        style,
        algorithmVersion: INK_ALGORITHM_VERSION,
        createdAt: { ms: createdAt.ms, counter: createdAt.counter },
        ...(audio === undefined
          ? {}
          : { audio: { recordingId: audio.recordingId, offsetMs: audio.offsetMs } }),
        pressureMode: source === 'measured' ? 'measured' : 'simulated',
        samples,
      };
      finished = true;
      pool.release(buf);
      // region C6
      const kit = lineStyle === 'solid' ? null : dashKit();
      if (kit !== null) {
        return { stroke, outline: kit.styledOutline(stroke) };
      }
      // endregion C6
      return { stroke, outline };
    },
  };
}
