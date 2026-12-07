/**
 * Pure draw-and-hold shape snap state machine (SHP-1, ADR-0006 §4, ADR-0002 §7, B3 items 3 & 4).
 *
 * Reads drift (`snapDriftPt`), morph (`snapMorphMs`) and angle tolerance (`angleLockToleranceDeg`)
 * from `INPUT_CONFIG`; delay and enabled switch are supplied by the caller from synced prefs
 * (`snap.delayMs` / `snap.enabled` for pens; `snap.delayMs` / `highlighterStraight` for highlighter).
 */
import {
  SHAPE_KIND,
  recognizeShape,
  shapeSamples,
  snapAngle,
  straightLine,
  type Point,
  type PointColumns,
  type ShapeFit,
  type StrokeData,
} from '@/ink';
import { scheduleClockTimer, type Clock, type TimerCancel } from '@/lib/clock';
import { INPUT_CONFIG } from '../input/config';

const DEG_TO_RAD = Math.PI / 180;
const PEN_LOCK_ANGLES = Object.freeze([
  0,
  Math.PI / 4,
  Math.PI / 2,
  (3 * Math.PI) / 4,
  Math.PI,
  -Math.PI / 4,
  -Math.PI / 2,
  (-3 * Math.PI) / 4,
]);
const HIGHLIGHTER_LOCK_ANGLES = Object.freeze([0, Math.PI / 2]);

export type DrawHoldMode = 'shape' | 'straight';

export interface DrawHoldOptions {
  readonly mode: DrawHoldMode;
  readonly clock: Clock;
  readonly enabled: boolean;
  readonly delayMs: number;
  readonly angleLock: boolean;
  readonly reducedMotion: boolean;
  readonly getPoints: () => PointColumns;
  readonly getRawStroke: () => StrokeData;
  readonly onSnap: (fit: ShapeFit, snappedStroke: StrokeData, at: number) => void;
  readonly onAdjust: (fit: ShapeFit, snappedStroke: StrokeData, morphProgress: number) => void;
}

export interface DrawHoldController {
  readonly snapped: boolean;
  readonly fit: ShapeFit | null;
  readonly snappedStroke: StrokeData | null;
  readonly morphProgress: number;
  onPoint(at: Point, t: number): void;
  cancel(): void;
}

/**
 * Adjusts a recognised `ShapeFit` as the user drags after holding (B3 item 3).
 * Line: moves end point (with optional 0°/45°/90° or 0°/90° angle lock).
 * Rectangle: adjusts corner relative to anchor corner / centre.
 * Ellipse: adjusts radius from centre to pointer.
 * Triangle / Polygon / Polyline: scales proportionally from centroid or adjusts end vertex.
 */
export function adjustFit(
  base: ShapeFit,
  pointer: Point,
  options: { readonly mode: DrawHoldMode; readonly angleLock: boolean },
): ShapeFit {
  const angleTolRad = INPUT_CONFIG.angleLockToleranceDeg.value * DEG_TO_RAD;
  const p = base.params;
  switch (base.kind) {
    case SHAPE_KIND.line: {
      const x0 = p[0] ?? 0;
      const y0 = p[1] ?? 0;
      const dx = pointer.x - x0;
      const dy = pointer.y - y0;
      const len = Math.hypot(dx, dy);
      if (len < 1e-3) return base;
      let angle = Math.atan2(dy, dx);
      if (options.angleLock) {
        const targets =
          options.mode === 'straight' ? [0, Math.PI / 2, Math.PI, -Math.PI / 2] : PEN_LOCK_ANGLES;
        angle = snapAngle(angle, targets, angleTolRad);
      }
      const x1 = x0 + Math.cos(angle) * len;
      const y1 = y0 + Math.sin(angle) * len;
      return {
        kind: SHAPE_KIND.line,
        params: Object.freeze([x0, y0, x1, y1].map(Math.fround)),
      };
    }
    case SHAPE_KIND.rectangle: {
      const cx = p[0] ?? 0;
      const cy = p[1] ?? 0;
      const theta = p[4] ?? 0;
      const cos = Math.cos(-theta);
      const sin = Math.sin(-theta);
      const lx = (pointer.x - cx) * cos - (pointer.y - cy) * sin;
      const ly = (pointer.x - cx) * sin + (pointer.y - cy) * cos;
      const w = Math.max(4, Math.abs(lx) * 2);
      const h = Math.max(4, Math.abs(ly) * 2);
      return {
        kind: SHAPE_KIND.rectangle,
        params: Object.freeze([cx, cy, w, h, theta].map(Math.fround)),
      };
    }
    case SHAPE_KIND.ellipse: {
      const cx = p[0] ?? 0;
      const cy = p[1] ?? 0;
      const theta = p[4] ?? 0;
      const cos = Math.cos(-theta);
      const sin = Math.sin(-theta);
      const lx = (pointer.x - cx) * cos - (pointer.y - cy) * sin;
      const ly = (pointer.x - cx) * sin + (pointer.y - cy) * cos;
      const rx = Math.max(2, Math.abs(lx));
      const ry = Math.max(2, Math.abs(ly));
      return {
        kind: SHAPE_KIND.ellipse,
        params: Object.freeze([cx, cy, rx, ry, theta].map(Math.fround)),
      };
    }
    case SHAPE_KIND.polyline: {
      if (p.length < 4) return base;
      const next = [...p];
      next[next.length - 2] = Math.fround(pointer.x);
      next[next.length - 1] = Math.fround(pointer.y);
      return { kind: SHAPE_KIND.polyline, params: Object.freeze(next) };
    }
    case SHAPE_KIND.triangle:
    case SHAPE_KIND.polygon: {
      if (p.length < 6) return base;
      let cx = 0;
      let cy = 0;
      const count = p.length / 2;
      for (let i = 0; i < p.length; i += 2) {
        cx += p[i] ?? 0;
        cy += p[i + 1] ?? 0;
      }
      cx /= count;
      cy /= count;
      let baseRadius = 0;
      for (let i = 0; i < p.length; i += 2) {
        baseRadius = Math.max(baseRadius, Math.hypot((p[i] ?? 0) - cx, (p[i + 1] ?? 0) - cy));
      }
      const nextRadius = Math.hypot(pointer.x - cx, pointer.y - cy);
      if (baseRadius < 1e-3 || nextRadius < 2) return base;
      const scale = nextRadius / baseRadius;
      const next: number[] = [];
      for (let i = 0; i < p.length; i += 2) {
        next.push(
          Math.fround(cx + ((p[i] ?? 0) - cx) * scale),
          Math.fround(cy + ((p[i + 1] ?? 0) - cy) * scale),
        );
      }
      return { kind: base.kind, params: Object.freeze(next) };
    }
  }
}

export function createDrawHold(options: DrawHoldOptions): DrawHoldController {
  const driftPt = INPUT_CONFIG.snapDriftPt.value;
  const morphMs = options.reducedMotion ? 0 : INPUT_CONFIG.snapMorphMs.value;
  const angleTolRad = INPUT_CONFIG.angleLockToleranceDeg.value * DEG_TO_RAD;

  let anchor: Point | null = null;
  let timer: TimerCancel | null = null;
  let morphTimer: TimerCancel | null = null;
  let snapped = false;
  let currentFit: ShapeFit | null = null;
  let currentStroke: StrokeData | null = null;
  let morphProgress = 0;
  let snapStartT = 0;
  let cancelled = false;

  function clearTimers(): void {
    timer?.();
    timer = null;
    morphTimer?.();
    morphTimer = null;
  }

  function recognize(): ShapeFit | null {
    const pts = options.getPoints();
    if (options.mode === 'straight') {
      return straightLine(pts, HIGHLIGHTER_LOCK_ANGLES, angleTolRad);
    }
    const fit = recognizeShape(pts);
    if (fit === null) return null;
    if (fit.kind === SHAPE_KIND.line && options.angleLock) {
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = fit.params;
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len > 0) {
        const snappedAngle = snapAngle(Math.atan2(y1 - y0, x1 - x0), PEN_LOCK_ANGLES, angleTolRad);
        return {
          kind: SHAPE_KIND.line,
          params: Object.freeze(
            [x0, y0, x0 + Math.cos(snappedAngle) * len, y0 + Math.sin(snappedAngle) * len].map(
              Math.fround,
            ),
          ),
        };
      }
    }
    return fit;
  }

  function armTimer(atTime: number): void {
    timer?.();
    timer = null;
    if (!options.enabled || snapped || cancelled) return;
    timer = scheduleClockTimer(options.clock, options.delayMs, () => {
      timer = null;
      if (cancelled || snapped || !options.enabled) return;
      const fit = recognize();
      if (fit === null) return;
      const raw = options.getRawStroke();
      const regenerated = shapeSamples(fit, raw);
      if (regenerated === null) return;
      snapped = true;
      currentFit = fit;
      currentStroke = regenerated;
      snapStartT = options.clock.now();
      morphProgress = morphMs <= 0 ? 1 : 0;
      options.onSnap(fit, regenerated, atTime + options.delayMs);
      if (morphMs > 0) {
        const tickMorph = (): void => {
          if (cancelled || currentFit === null || currentStroke === null) return;
          const elapsed = options.clock.now() - snapStartT;
          morphProgress = Math.min(1, elapsed / morphMs);
          options.onAdjust(currentFit, currentStroke, morphProgress);
          if (morphProgress < 1) {
            morphTimer = scheduleClockTimer(options.clock, 16, tickMorph);
          } else {
            morphTimer = null;
          }
        };
        morphTimer = scheduleClockTimer(options.clock, 16, tickMorph);
      }
    });
  }

  return {
    get snapped() {
      return snapped;
    },
    get fit() {
      return currentFit;
    },
    get snappedStroke() {
      return currentStroke;
    },
    get morphProgress() {
      return morphProgress;
    },
    onPoint(at: Point, t: number): void {
      if (cancelled || !options.enabled) return;
      if (snapped && currentFit !== null) {
        const adjusted = adjustFit(currentFit, at, {
          mode: options.mode,
          angleLock: options.angleLock,
        });
        const raw = options.getRawStroke();
        const regenerated = shapeSamples(adjusted, raw);
        if (regenerated !== null) {
          currentFit = adjusted;
          currentStroke = regenerated;
          morphProgress = 1;
          morphTimer?.();
          morphTimer = null;
          options.onAdjust(adjusted, regenerated, 1);
        }
        return;
      }
      if (anchor === null) {
        anchor = at;
        armTimer(t);
        return;
      }
      const dist = Math.hypot(at.x - anchor.x, at.y - anchor.y);
      if (dist > driftPt) {
        anchor = at;
        armTimer(t);
      }
    },
    cancel(): void {
      cancelled = true;
      clearTimers();
    },
  };
}
