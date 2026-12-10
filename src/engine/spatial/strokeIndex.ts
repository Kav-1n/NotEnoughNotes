/**
 * One spatial index per loaded page (B1b item 15): decoded strokes in an rbush keyed by `strokeBounds` padded by
 * `INDEX_PAD_PT`, plus the z-order (`createdAt` HLC, then id) every renderer and hit test uses.
 */
import RBush, { type BBox } from 'rbush';
import {
  canRender,
  decodeStroke,
  inflate,
  outlineStroke,
  strokeBounds,
  strokeTouches,
  TOOL,
  type Outline,
  type StrokeData,
} from '@/ink';
import type { Point, Rect } from '@/lib/pure/geometry';
// region C6
import { isFilled } from '@/ink';
// endregion C6

/**
 * Index padding in page pt. The spec asks for "strokeBounds + 1 device px"; device px depend on the zoom, so the index
 * pads by 1 pt (≥ 1 device px at every zoom ≥ 100 % on a 1× screen) and tile invalidation adds 1 device px at the
 * current scale on top of the exact bounds (deviation noted in docs/notes/B1b.md).
 */
export const INDEX_PAD_PT = 1;

export interface IndexedStroke extends BBox {
  readonly id: string;
  readonly data: StrokeData;
  /** Exact `strokeBounds` (page pt, unpadded). */
  readonly bounds: Rect;
  readonly highlighter: boolean;
  // region C6
  /** The stroke draws a shape fill (`isFilled`): the base layer paints it, under the highlighter (C6 item 3). */
  readonly filled: boolean;
  // endregion C6
}

export type UpsertResult =
  | { readonly kind: 'ok'; readonly prev: IndexedStroke | null; readonly next: IndexedStroke }
  | {
      readonly kind: 'skipped';
      readonly prev: IndexedStroke | null;
      readonly reason: 'decode' | 'unrenderable';
    };

export interface StrokeIndex {
  /** Decodes and (re)indexes a stroke; failures are counted and the stroke is left out. */
  upsert(id: string, bytes: Uint8Array): UpsertResult;
  /** Indexes an already decoded stroke (the local commit path: no re-decode). */
  put(id: string, data: StrokeData): IndexedStroke | null;
  remove(id: string): IndexedStroke | null;
  get(id: string): IndexedStroke | undefined;
  /** Strokes whose padded bounds meet `rect` (page pt), in z-order (bottom first). */
  search(rect: Rect): IndexedStroke[];
  /** Every stroke in z-order (bottom first). */
  all(): IndexedStroke[];
  /** The stroke's outline (cached until the stroke changes). */
  outline(id: string): Outline | null;
  strokesAt(at: Point, tolerancePt: number): string[];
  strokesTouching(path: readonly Point[], radiusPt: number): string[];
  hasHighlighterIn(rect: Rect): boolean;
  readonly size: number;
  readonly decodeFailures: number;
  readonly unrenderable: number;
  clear(): void;
}

/** Bottom-first z-order: `createdAt` (ms, counter), then id. */
export function compareZ(a: IndexedStroke, b: IndexedStroke): number {
  const ca = a.data.createdAt;
  const cb = b.data.createdAt;
  if (ca.ms !== cb.ms) return ca.ms - cb.ms;
  if (ca.counter !== cb.counter) return ca.counter - cb.counter;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function toBox(r: Rect): BBox {
  return { minX: r.x, minY: r.y, maxX: r.x + r.w, maxY: r.y + r.h };
}

export function createStrokeIndex(): StrokeIndex {
  const tree = new RBush<IndexedStroke>();
  const byId = new Map<string, IndexedStroke>();
  const outlines = new Map<string, Outline>();
  const failed = new Set<string>();
  const skipped = new Set<string>();

  function drop(id: string): IndexedStroke | null {
    const prev = byId.get(id) ?? null;
    if (prev !== null) {
      tree.remove(prev);
      byId.delete(id);
      outlines.delete(id);
    }
    return prev;
  }

  function put(id: string, data: StrokeData): IndexedStroke | null {
    failed.delete(id);
    if (!canRender(data)) {
      drop(id);
      skipped.add(id);
      return null;
    }
    skipped.delete(id);
    drop(id);
    const bounds = strokeBounds(data);
    const entry: IndexedStroke = Object.freeze({
      ...toBox(inflate(bounds, INDEX_PAD_PT)),
      id,
      data,
      bounds,
      highlighter: data.tool === TOOL.highlighter,
      // region C6
      filled: isFilled(data),
      // endregion C6
    });
    tree.insert(entry);
    byId.set(id, entry);
    return entry;
  }

  function outline(id: string): Outline | null {
    const cached = outlines.get(id);
    if (cached !== undefined) return cached;
    const entry = byId.get(id);
    if (entry === undefined) return null;
    const o = outlineStroke(entry.data);
    outlines.set(id, o);
    return o;
  }

  return {
    upsert(id, bytes) {
      const decoded = decodeStroke(bytes);
      if (!decoded.ok) {
        const prev = drop(id);
        skipped.delete(id);
        failed.add(id);
        return { kind: 'skipped', prev, reason: 'decode' };
      }
      const prev = byId.get(id) ?? null;
      const next = put(id, decoded.stroke);
      return next === null
        ? { kind: 'skipped', prev, reason: 'unrenderable' }
        : { kind: 'ok', prev, next };
    },
    put,
    remove(id) {
      failed.delete(id);
      skipped.delete(id);
      return drop(id);
    },
    get: (id) => byId.get(id),
    search(rect) {
      return tree.search(toBox(rect)).sort(compareZ);
    },
    all() {
      return [...byId.values()].sort(compareZ);
    },
    outline,
    strokesAt(at, tolerancePt) {
      const box = {
        x: at.x - tolerancePt,
        y: at.y - tolerancePt,
        w: tolerancePt * 2,
        h: tolerancePt * 2,
      };
      const hits: string[] = [];
      for (const e of tree.search(toBox(box)).sort(compareZ).reverse()) {
        const o = outline(e.id);
        if (o !== null && strokeTouches(o, [at], tolerancePt)) hits.push(e.id);
      }
      return hits;
    },
    strokesTouching(path, radiusPt) {
      if (path.length === 0) return [];
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of path) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
      const box = {
        minX: minX - radiusPt,
        minY: minY - radiusPt,
        maxX: maxX + radiusPt,
        maxY: maxY + radiusPt,
      };
      const hits: string[] = [];
      for (const e of tree.search(box).sort(compareZ).reverse()) {
        const o = outline(e.id);
        if (o !== null && strokeTouches(o, path, radiusPt)) hits.push(e.id);
      }
      return hits;
    },
    hasHighlighterIn(rect) {
      return tree.search(toBox(rect)).some((e) => e.highlighter);
    },
    get size() {
      return byId.size;
    },
    get decodeFailures() {
      return failed.size;
    },
    get unrenderable() {
      return skipped.size;
    },
    clear() {
      tree.clear();
      byId.clear();
      outlines.clear();
      failed.clear();
      skipped.clear();
    },
  };
}
