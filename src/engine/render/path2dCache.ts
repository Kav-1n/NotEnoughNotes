/**
 * Per-stroke path cache (ADR-0002 §6, A4 F15): `{ path, bbox, createdAt }` built once per stroke through B1a
 * `traceOutline` (a `Path2D` is a `PathSink`) and reused by every tile render. Entries are evicted when the page
 * unmounts or the stroke changes or is removed; nothing is persisted.
 *
 * Wet ink and committed tiles both fill through `fillOutline`, so they share the outline, the path commands, the fill
 * rule and the colour (E1).
 */
import {
  OUTLINE_FILL_RULE,
  resolveInkColor,
  TOOL,
  traceOutline,
  type HlcStamp,
  type Outline,
  type PathSink,
  type StrokeData,
  type ToolCode,
} from '@/ink';
import type { Rect } from '@/lib/pure/geometry';
import type { Ctx2D } from '../types';
// region C6
import {
  arrowKit,
  dashKit,
  fillPolygon,
  lineStyleOf,
  loadArrowKit,
  loadDashKit,
  needsArrowKit,
} from '@/ink';
// endregion C6

/** Creates an empty path (`new Path2D()` in browsers; a recording sink in tests). */
export type PathFactory = () => PathSink;

export const browserPathFactory: PathFactory = () => new Path2D();

export interface CachedPath {
  readonly path: PathSink;
  readonly bbox: Rect;
  readonly createdAt: HlcStamp;
  // region C6
  /** The closed shape's fill (`fillPolygon`), present only when the stroke draws one (C6 item 3). */
  readonly fill?: PathSink;
  // endregion C6
}

/** Paper tone the colour is resolved for (`unknown` tones arrive here already mapped to light). */
export type InkTone = 'light' | 'dark';

const colorCache = new Map<string, string>();
const COLOR_CACHE_MAX = 512;

/**
 * The stored light-paper colour adapted to the page tone (B1a `resolveInkColor`; `darkPaperHex` is the page's dark
 * paper surface when known), memoised.
 */
export function inkColor(
  stored: string,
  tool: ToolCode,
  tone: InkTone,
  darkPaperHex?: string,
): string {
  const role = tool === TOOL.highlighter ? 'highlighter' : 'pen';
  const key = `${stored}|${role}|${tone}|${darkPaperHex ?? ''}`;
  let c = colorCache.get(key);
  if (c === undefined) {
    try {
      c =
        darkPaperHex === undefined
          ? resolveInkColor(stored, tone, role)
          : resolveInkColor(stored, tone, role, darkPaperHex);
    } catch {
      // A colour the codec accepted but the resolver rejects renders as stored rather than throwing in a frame.
      c = stored;
    }
    if (colorCache.size >= COLOR_CACHE_MAX) colorCache.clear();
    colorCache.set(key, c);
  }
  return c;
}

/** Fills a traced outline path with the shared fill rule (E1). */
export function fillPath(ctx: Ctx2D, path: PathSink, color: string): void {
  ctx.fillStyle = color;
  ctx.fill(path as Path2D, OUTLINE_FILL_RULE);
}

/** Traces `outline` into a fresh path and fills it: the wet-ink path (E1). */
export function fillOutline(
  ctx: Ctx2D,
  outline: Outline,
  color: string,
  makePath: PathFactory,
): PathSink {
  const path = makePath();
  traceOutline(outline, path);
  fillPath(ctx, path, color);
  return path;
}

export interface Path2DCache {
  /** The cached path for `data`, built on first use (rebuilt when `data` is a different record). */
  get(
    pageId: string,
    strokeId: string,
    data: StrokeData,
    bbox: Rect,
    outline: () => Outline | null,
  ): CachedPath | null;
  evict(pageId: string, strokeId: string): void;
  evictPage(pageId: string): void;
  readonly size: number;
  clear(): void;
}

interface Slot {
  readonly data: StrokeData;
  readonly entry: CachedPath;
}

export function createPath2DCache(makePath: PathFactory = browserPathFactory): Path2DCache {
  const pages = new Map<string, Map<string, Slot>>();
  let size = 0;
  // region C6
  // Paths of dashed or dotted strokes traced solid before the dash kit loaded (C6 split). When it lands they are
  // dropped, so the tiles' redraw (`tiles.ts`) traces them dashed.
  const solidFallbacks = new WeakSet<CachedPath>();
  // region C6b
  // Paths of dashed or dotted polylines traced before the arrow kit loaded, whose heads drew dashed (C6b T14m): when
  // it lands they are dropped too, and the tiles redraw them with whole heads.
  const headFallbacks = new WeakSet<CachedPath>();
  const dropMarked = (marked: WeakSet<CachedPath>): void => {
    for (const page of pages.values()) {
      for (const [strokeId, slot] of page) {
        if (marked.has(slot.entry) && page.delete(strokeId)) size -= 1;
      }
    }
  };
  // endregion C6b
  if (dashKit() === null) {
    void loadDashKit().then((kit) => {
      if (kit !== null) dropMarked(solidFallbacks);
    });
  }
  // region C6b
  if (arrowKit() === null) {
    void loadArrowKit().then((kit) => {
      if (kit !== null) dropMarked(headFallbacks);
    });
  }
  // endregion C6b
  // endregion C6
  return {
    get(pageId, strokeId, data, bbox, outline) {
      let page = pages.get(pageId);
      const hit = page?.get(strokeId);
      if (hit?.data === data) return hit.entry;
      const o = outline();
      if (o === null) return null;
      const path = makePath();
      // region C6
      // A dashed or dotted stroke draws its dash outline; `outline` (solid) stays the caller's hit-test outline.
      // Until the dash kit loads it draws solid too, marked so the kit's arrival drops it.
      const kit = lineStyleOf(data) === 'solid' ? undefined : dashKit();
      traceOutline(kit ? kit.styledOutline(data) : o, path);
      const polygon = fillPolygon(data);
      let fill: PathSink | null = null;
      if (polygon !== null) {
        const sink = makePath();
        polygon.forEach((pt, i) => {
          if (i === 0) sink.moveTo(pt.x, pt.y);
          else sink.lineTo(pt.x, pt.y);
        });
        sink.closePath();
        fill = sink;
      }
      const entry: CachedPath = Object.freeze(
        fill === null
          ? { path, bbox, createdAt: data.createdAt }
          : { path, bbox, createdAt: data.createdAt, fill },
      );
      if (kit === null) solidFallbacks.add(entry);
      else if (kit !== undefined && needsArrowKit(data) && arrowKit() === null)
        headFallbacks.add(entry);
      // endregion C6
      if (page === undefined) {
        page = new Map();
        pages.set(pageId, page);
      }
      if (hit === undefined) size += 1;
      page.set(strokeId, { data, entry });
      return entry;
    },
    evict(pageId, strokeId) {
      const page = pages.get(pageId);
      if (page?.delete(strokeId) === true) size -= 1;
    },
    evictPage(pageId) {
      const page = pages.get(pageId);
      if (page !== undefined) {
        size -= page.size;
        pages.delete(pageId);
      }
    },
    get size() {
      return size;
    },
    clear() {
      pages.clear();
      size = 0;
    },
  };
}
