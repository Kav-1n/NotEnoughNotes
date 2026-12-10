/**
 * Shared pen core (`ballpoint`, `fountain`, `fineliner`, and factory accepts code 5 for B1p/B3x;
 * B3 items 1, 2, 3, 8; B3-fix rulings 1, 2, 7, 15, 18; ADR-0002 §7; ADR-0006 §4).
 *
 * Uses B1a `createOutlineBuilder`, B1b wet-ink/prediction/history/`sliceStroke` rules,
 * draw-and-hold shape snap (`createDrawHold`), stroke-end filter order (item 2), and hover preview.
 * Reads `snap.enabled` and `snap.delayMs` through the engine-private `gesturePrefs` channel.
 */
import {
  MAX_SAMPLES,
  TOOL,
  createOutlineBuilder,
  encodeStroke,
  isValidAudio,
  maxFootprintRadius,
  outlineStroke,
  shapeSamples,
  sliceStroke,
  strokeBounds,
  type AudioRef,
  type FinishOptions,
  type OutlineBuilder,
  type PointerReading,
  type PointerType,
  type PressureSource,
  type StrokeData,
  type StrokeStyle,
  type ToolCode,
} from '@/ink';
import type {
  CancelReason,
  PenToolId,
  RecordingClock,
  Tool,
  ToolContext,
  ToolFactory,
  ToolPointer,
} from '../types';
import { createDrawHold, type DrawHoldController } from './drawHold';
import { readGesturePrefs } from './gesturePrefs';
import { createHoverPreview } from './hover';
import { DEFAULT_HOVER_PREVIEW, DEFAULT_PEN_STYLE, DEFAULT_TOOLS_STATE } from './prefs';
// region C6
import { canFill, dashKit, fillPolygon, lineStyleOf, withFill } from '@/ink';
// endregion C6

export const BALLPOINT_ID = 'ballpoint';
export const FOUNTAIN_ID = 'fountain';
export const FINELINER_ID = 'fineliner';
// B3x: named exception 1 — Pencil tool id
export const PENCIL_ID = 'pencil';

/** Obsidian `ink.pen.obsidian` (tokens.md §2.2), 2 pt (03-tool-options §2.1), stabiliser 0. */
export const BALLPOINT_DEFAULT_STYLE: StrokeStyle = DEFAULT_PEN_STYLE;

/** Splits a stroke into pieces of at most `MAX_SAMPLES` samples that share their boundary sample. */
export function splitForStorage(stroke: StrokeData, max = MAX_SAMPLES): StrokeData[] {
  const n = stroke.samples.x.length;
  if (n <= max) return [stroke];
  const ranges: { from: number; to: number }[] = [];
  // Consecutive pieces share one sample so the line stays continuous.
  for (let from = 0; from < n - 1; from += max - 1) {
    ranges.push({ from, to: Math.min(n - 1, from + max - 1) });
  }
  return sliceStroke(stroke, ranges);
}

/**
 * Samples the recording clock once, at pen-down: `null` while nothing records. The offset is rounded to whole ms; a
 * reference the codec would refuse is dropped, so it can never cost the stroke (B1b-fix ruling 2).
 */
export function audioAtPenDown(clock: RecordingClock | undefined): AudioRef | null {
  const current = clock?.current() ?? null;
  if (current === null) return null;
  const audio = {
    recordingId: current.recordingId,
    offsetMs: Math.max(0, Math.round(current.offsetMs)),
  };
  return isValidAudio(audio) ? audio : null;
}

/**
 * HF3 (option D): a lifting pen often reports its last reading at the last position with pressure 0 (buttons 0).
 * For a stroke whose pressure is measured, that reading would thin the committed end where the wet ink was full, so
 * a lift reading with pressure 0 (or none) takes the last measured pressure. Input level only: strokes from a pen
 * without pressure (simulated, USB-C Pencil), touch and mouse, and strokes whose source is still pending, keep their
 * readings, and so does the pressure probe, which counts a `buttons 0` reading as measured.
 */
export function steadyLiftReadings(
  readings: readonly PointerReading[],
  pointerType: PointerType,
  source: PressureSource,
  lastPressure: number | null,
): readonly PointerReading[] {
  if (pointerType !== 'pen' || source !== 'measured' || lastPressure === null) return readings;
  let last = lastPressure;
  let out: PointerReading[] | null = null;
  for (let i = 0; i < readings.length; i++) {
    const r = readings[i];
    if (r === undefined) continue;
    if (Number.isFinite(r.pressure) && r.pressure > 0) {
      last = r.pressure;
      continue;
    }
    out ??= readings.slice();
    out[i] = { ...r, pressure: last };
  }
  return out ?? readings;
}

/** The last finite pressure above 0 in `readings`, else `fallback`. */
function lastMeasuredPressure(
  readings: readonly PointerReading[],
  fallback: number | null,
): number | null {
  let last = fallback;
  for (const r of readings) {
    if (Number.isFinite(r.pressure) && r.pressure > 0) last = r.pressure;
  }
  return last;
}

interface PenContact {
  readonly pageId: string;
  readonly builder: OutlineBuilder;
  readonly style: StrokeStyle;
  readonly pointsX: number[];
  readonly pointsY: number[];
  readonly hold: DrawHoldController | null;
  readonly audioAtDown: AudioRef | null;
  rawStroke: StrokeData | null;
  wetMorphStroke: StrokeData | null;
  /** The last pressure above 0 pushed to the builder (option D), `null` before one. */
  lastPressure: number | null;
}

export function createPenTool(id: PenToolId, code: ToolCode): ToolFactory {
  return (ctx: ToolContext): Tool => {
    const contacts = new Map<number, PenContact>();
    const hover = createHoverPreview(() => {
      ctx.overlay.request();
    });
    const paint = (style: StrokeStyle) => ({ color: style.color, tool: code });
    // region C6
    /** C6 item 4: with Auto-fill on, a snapped closed shape the tool can fill carries `filled`. */
    const autoFilled = (stroke: StrokeData): StrokeData =>
      (ctx.settings.snapshot().shapeAutoFill ?? false) && canFill(stroke)
        ? { ...stroke, style: withFill(stroke.style, true) }
        : stroke;
    /** C6 item 7: hold-snap morph and adjust frames draw the stroke's line style (solid until the dash kit loads). */
    const wetOutline = (stroke: StrokeData) => {
      const kit = lineStyleOf(stroke) === 'solid' ? null : dashKit();
      return kit === null ? outlineStroke(stroke) : kit.dashOutline(stroke);
    };
    /** C6 item 3: the wet fill shows once the morph reaches the fit (morph frames carry no `shape`) until lift. */
    const wetPaint = (style: StrokeStyle, stroke: StrokeData) => {
      const fill = fillPolygon(autoFilled(stroke));
      return fill === null ? paint(style) : { ...paint(style), fill };
    };
    // endregion C6

    function finishOptions(audioAtDown: AudioRef | null): FinishOptions {
      return audioAtDown === null
        ? { createdAt: ctx.hlc.now() }
        : {
            createdAt: ctx.hlc.now(),
            audio: { recordingId: audioAtDown.recordingId, offsetMs: audioAtDown.offsetMs },
          };
    }

    function drawWet(c: PenContact, p: ToolPointer): void {
      if (c.hold?.snapped) {
        const wetStroke = c.wetMorphStroke ?? c.hold.snappedStroke;
        if (wetStroke !== null) {
          // region C6
          ctx.wet.draw(c.pageId, wetOutline(wetStroke), wetPaint(c.style, wetStroke), null);
          // endregion C6
        }
        return;
      }
      const outline = c.builder.peek(p.predicted);
      ctx.wet.draw(c.pageId, outline, paint(c.style), c.builder.dirtyBounds());
    }

    function drop(pointerId: number): void {
      const c = contacts.get(pointerId);
      if (c !== undefined) {
        c.hold?.cancel();
        contacts.delete(pointerId);
      }
      if (contacts.size === 0) ctx.wet.clear();
    }

    function getOrFinishRaw(c: PenContact): StrokeData {
      c.rawStroke ??= c.builder.finish(finishOptions(c.audioAtDown)).stroke;
      return c.rawStroke;
    }

    function commit(c: PenContact): void {
      if ((c.rawStroke === null && c.builder.sampleCount === 0) || ctx.readOnly()) return;
      const raw = getOrFinishRaw(c);

      // Item 2(a): If draw-and-hold snapped, commit raw then shape under same strokeId; never call strokeEnd.
      if (c.hold?.snapped && c.hold.fit !== null) {
        const snapped = shapeSamples(c.hold.fit, raw);
        const rawPieces = splitForStorage(raw);
        if (snapped === null || rawPieces.length > 1) {
          const rawBytes = rawPieces.map((piece) => encodeStroke(piece));
          ctx.pages.edit(c.pageId, ctx.strings.strokeLabel, (page) => {
            for (const b of rawBytes) page.setStroke(ctx.ids.newId(), b, 'local');
          });
          return;
        }
        const strokeId = ctx.ids.newId();
        const rawBytes = encodeStroke(raw);
        // region C6
        const shapeBytes = encodeStroke(autoFilled(snapped));
        // endregion C6
        // History per A4 F7: raw in run 1, shape replaces under same strokeId in run 2.
        const first = ctx.pages.edit(c.pageId, ctx.strings.strokeLabel, (page) => {
          page.setStroke(strokeId, rawBytes, 'local');
        });
        if (first !== null) {
          ctx.pages.edit(c.pageId, ctx.strings.shapeLabel, (page) => {
            page.setStroke(strokeId, shapeBytes, 'local');
          });
        }
        return;
      }

      // Item 2(b): Offer stroke to strokeEnd filters; consumed → commit nothing, clear wet ink.
      const consumed = ctx.strokeEnd.run({
        pageId: c.pageId,
        toolId: id,
        data: raw,
        bounds: strokeBounds(raw),
      });
      if (consumed) return;

      // Item 2(c): Commit raw stroke in one history.run.
      const pieces = splitForStorage(raw);
      const bytes = pieces.map((piece) => encodeStroke(piece));
      ctx.pages.edit(c.pageId, ctx.strings.strokeLabel, (page) => {
        for (const b of bytes) page.setStroke(ctx.ids.newId(), b, 'local');
      });
    }

    function checkUsbcPressure(p: ToolPointer): void {
      if (p.pointerType !== 'pen') return;
      for (const s of p.samples) {
        if (s.pressure === 0) {
          ctx.settings.markUsbcPressureSeen?.();
          return;
        }
      }
    }

    return {
      onPointerDown(p) {
        hover.clear();
        if (contacts.has(p.pointerId)) return;
        checkUsbcPressure(p);
        const style = ctx.settings.style(id);
        const builder = createOutlineBuilder({
          tool: code,
          style,
          pointerType: p.pointerType,
          twistSeen: p.twistSeen,
        });
        const pointsX: number[] = [];
        const pointsY: number[] = [];
        const audioAtDown = audioAtPenDown(ctx.recordingClock);
        let cachedRaw: StrokeData | null = null;

        // Read live gesture prefs via engine-private channel (ruling 2; no literal defaults).
        const gestures = readGesturePrefs(ctx.settings);
        const angleLock =
          ctx.settings.snapshot().shapeAngleLock ?? DEFAULT_TOOLS_STATE.shapeAngleLock;

        const c: PenContact = {
          pageId: p.pageId,
          builder,
          style,
          pointsX,
          pointsY,
          hold: null,
          audioAtDown,
          rawStroke: null,
          wetMorphStroke: null,
          lastPressure: null,
        };

        const hold = createDrawHold({
          mode: 'shape',
          clock: ctx.clock,
          enabled: gestures['snap.enabled'],
          delayMs: gestures['snap.delayMs'],
          angleLock,
          // region C3
          // endregion C3
          reducedMotion: ctx.camera.reducedMotion,
          // Nit 18: do not snap when the raw stroke would split into multiple pieces.
          canSnap: () => builder.sampleCount <= MAX_SAMPLES,
          screenScale: () => ctx.camera.zoom(),
          getPoints: () => ({ x: pointsX, y: pointsY }),
          getRawStroke: () => {
            if (cachedRaw === null) {
              cachedRaw = builder.finish(finishOptions(audioAtDown)).stroke;
              c.rawStroke = cachedRaw;
            }
            return cachedRaw;
          },
          onSnap: (_fit, wetStroke, atTime) => {
            c.wetMorphStroke = wetStroke;
            // region C6
            ctx.wet.draw(p.pageId, wetOutline(wetStroke), wetPaint(style, wetStroke), null);
            // endregion C6
            const lastX = pointsX[pointsX.length - 1] ?? p.at.x;
            const lastY = pointsY[pointsY.length - 1] ?? p.at.y;
            ctx.haptic('alignment', { x: lastX, y: lastY }, p.pageId);
            ctx.emitGesture({ kind: 'holdShape', at: atTime });
          },
          onAdjust: (_fit, wetStroke) => {
            c.wetMorphStroke = wetStroke;
            // region C6
            ctx.wet.draw(p.pageId, wetOutline(wetStroke), wetPaint(style, wetStroke), null);
            // endregion C6
          },
        });

        const contactWithHold: PenContact = { ...c, hold };
        // Keep shared reference so getRawStroke/onSnap/onAdjust mutate the stored contact.
        Object.assign(c, contactWithHold);
        contacts.set(p.pointerId, c);
        builder.push(p.samples);
        c.lastPressure = lastMeasuredPressure(p.samples, c.lastPressure);
        for (const s of p.samples) {
          pointsX.push(s.x);
          pointsY.push(s.y);
        }
        c.hold?.onPoint(p.at, p.t);
        drawWet(c, p);
      },
      onPointerMove(p) {
        const c = contacts.get(p.pointerId);
        if (c === undefined) return;
        checkUsbcPressure(p);
        if (!c.hold?.snapped) {
          c.builder.push(p.samples);
          c.lastPressure = lastMeasuredPressure(p.samples, c.lastPressure);
          for (const s of p.samples) {
            c.pointsX.push(s.x);
            c.pointsY.push(s.y);
          }
        }
        c.hold?.onPoint(p.at, p.t);
        drawWet(c, p);
      },
      onPointerUp(p) {
        const c = contacts.get(p.pointerId);
        if (c === undefined) return;
        if (!c.hold?.snapped) {
          // Option D (HF3): a pressure-0 lift reading never changes a measured stroke's end.
          c.builder.push(
            steadyLiftReadings(p.samples, p.pointerType, c.builder.pressureSource, c.lastPressure),
          );
        }
        try {
          commit(c);
        } finally {
          drop(p.pointerId);
        }
      },
      onPointerCancel(p, _reason: CancelReason) {
        if (!contacts.has(p.pointerId)) return;
        drop(p.pointerId);
      },
      onHover(p) {
        if (contacts.size > 0) {
          hover.clear();
          return;
        }
        hover.update(p);
      },
      overlayActive: () =>
        hover.active() && (ctx.settings.hoverPreview?.() ?? DEFAULT_HOVER_PREVIEW),
      renderOverlay(o) {
        const style = ctx.settings.style(id);
        hover.render(o, ctx.settings.hoverPreview?.() ?? DEFAULT_HOVER_PREVIEW, {
          kind: 'nib',
          // B3x: pencil hover footprint via maxFootprintRadius
          diameterPt:
            code === TOOL.pencil ? maxFootprintRadius({ tool: code, style }) * 2 : style.width,
          color: style.color,
        });
      },
      cursor: () => {
        const style = ctx.settings.style(id);
        return {
          css: 'crosshair',
          hoverRadiusPt:
            code === TOOL.pencil ? maxFootprintRadius({ tool: code, style }) : style.width / 2,
        };
      },
      deactivate() {
        for (const c of contacts.values()) c.hold?.cancel();
        contacts.clear();
        hover.clear();
        ctx.wet.clear();
      },
    };
  };
}

export const createFountain: ToolFactory = createPenTool(FOUNTAIN_ID, TOOL.fountain);
export const createFineliner: ToolFactory = createPenTool(FINELINER_ID, TOOL.fineliner);
// B3x: named exception 1 — Pencil tool factory
export const createPencil: ToolFactory = createPenTool(PENCIL_ID, TOOL.pencil);
