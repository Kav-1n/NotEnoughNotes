/**
 * Study Tape eraser shield (INK-7; B3x item 6, rulings 1–3).
 *
 * One session per eraser gesture (`createTapeShieldSession`) records every covered Study Tape
 * strip on the page (id, outline, bounds, stroke order) and keeps it for the whole gesture so
 * hidden ink is never erased even after an earlier batch erases or cuts the strip.
 *
 * "Under" follows screen z-order:
 * - Highlighters draw on base tiles below every pen and tape stroke, so a highlighter that meets
 *   a covered strip is always under it regardless of age.
 * - Pen-role strokes (pen, pencil, tape) follow `compareZ` order: `createdAt.ms`, `counter`, `id`.
 *
 * Tape candidates always pass; revealed strips are never recorded.
 */
import {
  canRender,
  isTapeRevealed,
  maxFootprintRadius,
  outlineStroke,
  strokeBounds,
  strokeTouches,
  TOOL,
  type Outline,
  type Point,
  type Rect,
  type StrokeData,
} from '@/ink';
import type { EraserMode } from '../types';

export interface OrderedStroke {
  readonly id: string;
  readonly stroke: StrokeData;
}

export interface TapeShieldSession {
  filter(
    candidateIds: readonly string[],
    eraserPath: readonly Point[],
    radius: number,
    mode?: EraserMode,
  ): string[];
}

interface RecordedStrip {
  readonly id: string;
  readonly stroke: StrokeData;
  readonly outline: Outline;
  readonly bounds: Rect;
}

/**
 * Bottom-first z-order comparator matching `compareZ` (`src/engine/spatial/strokeIndex.ts:65-71`):
 * `createdAt.ms`, then `createdAt.counter`, then lexicographical `id`.
 */
export function compareStrokeOrder(
  aId: string,
  a: StrokeData,
  bId: string,
  b: StrokeData,
): number {
  if (a.createdAt.ms !== b.createdAt.ms) return a.createdAt.ms - b.createdAt.ms;
  if (a.createdAt.counter !== b.createdAt.counter) {
    return a.createdAt.counter - b.createdAt.counter;
  }
  return aId < bId ? -1 : aId > bId ? 1 : 0;
}

function isUnderStrip(
  candidateId: string,
  candidate: StrokeData,
  strip: RecordedStrip,
): boolean {
  if (candidate.tool === TOOL.tape) return false;
  if (candidate.tool === TOOL.highlighter) return true;
  return compareStrokeOrder(candidateId, candidate, strip.id, strip.stroke) < 0;
}

function rectsOverlap(a: Rect, b: Rect, pad = 0): boolean {
  return (
    a.x - pad <= b.x + b.w &&
    a.x + a.w + pad >= b.x &&
    a.y - pad <= b.y + b.h &&
    a.y + a.h + pad >= b.y
  );
}

function pathBounds(path: readonly Point[]): Rect {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of path) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

function strokePoints(stroke: StrokeData): Point[] {
  const { x, y } = stroke.samples;
  const pts: Point[] = [];
  for (let i = 0; i < x.length; i++) {
    pts.push({ x: x[i] ?? 0, y: y[i] ?? 0 });
  }
  return pts;
}

/**
 * Creates a gesture-scoped tape shield session. The initial page walk is deferred until the
 * first batch that has candidates; remote covered strips appearing mid-gesture join when a
 * batch's candidates include them.
 */
export function createTapeShieldSession(
  page: { strokeIds(): string[] },
  lookup: (id: string) => StrokeData | null,
): TapeShieldSession {
  let initialized = false;
  const recorded = new Map<string, RecordedStrip>();

  function recordIfCovered(id: string, stroke: StrokeData): void {
    if (recorded.has(id)) return;
    if (stroke.tool !== TOOL.tape || !canRender(stroke) || isTapeRevealed(stroke)) return;
    recorded.set(id, {
      id,
      stroke,
      outline: outlineStroke(stroke),
      bounds: strokeBounds(stroke),
    });
  }

  return {
    filter(
      candidateIds: readonly string[],
      eraserPath: readonly Point[],
      radius: number,
      mode: EraserMode = 'stroke',
    ): string[] {
      if (
        candidateIds.length === 0 ||
        eraserPath.length === 0 ||
        !Number.isFinite(radius) ||
        radius < 0
      ) {
        return [...candidateIds];
      }

      if (!initialized) {
        initialized = true;
        for (const sid of page.strokeIds()) {
          const s = lookup(sid);
          if (s !== null) recordIfCovered(sid, s);
        }
      }

      for (const cid of candidateIds) {
        if (!recorded.has(cid)) {
          const s = lookup(cid);
          if (s !== null) recordIfCovered(cid, s);
        }
      }

      if (recorded.size === 0) {
        return [...candidateIds];
      }

      const pBounds = mode === 'precise' ? pathBounds(eraserPath) : null;
      const out: string[] = [];

      for (const id of candidateIds) {
        const candidate = lookup(id);
        if (candidate === null || candidate.tool === TOOL.tape) {
          out.push(id);
          continue;
        }

        const candBounds = strokeBounds(candidate);
        const candRadius = maxFootprintRadius(candidate);
        let candPoints: Point[] | null = null;
        let shielded = false;

        for (const strip of recorded.values()) {
          if (!isUnderStrip(id, candidate, strip)) continue;
          if (!rectsOverlap(strip.bounds, candBounds)) continue;
          if (pBounds !== null) {
            const pad = radius + candRadius;
            if (!rectsOverlap(strip.bounds, pBounds, pad)) continue;
            if (!strokeTouches(strip.outline, eraserPath, pad)) continue;
          }
          candPoints ??= strokePoints(candidate);
          if (strokeTouches(strip.outline, candPoints, candRadius)) {
            shielded = true;
            break;
          }
        }

        if (!shielded) {
          out.push(id);
        }
      }

      return out;
    },
  };
}

/**
 * Pure single-batch convenience wrapper over `createTapeShieldSession`.
 */
export function tapeShield(
  strokes: readonly OrderedStroke[],
  candidateIds: readonly string[],
  eraserPath: readonly Point[],
  radius: number,
  mode: EraserMode = 'stroke',
): string[] {
  const byId = new Map<string, StrokeData>();
  const ids: string[] = [];
  for (const entry of strokes) {
    byId.set(entry.id, entry.stroke);
    ids.push(entry.id);
  }
  const session = createTapeShieldSession({ strokeIds: () => ids }, (id) => byId.get(id) ?? null);
  return session.filter(candidateIds, eraserPath, radius, mode);
}
