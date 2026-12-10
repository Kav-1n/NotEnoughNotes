/**
 * Pure alignment-guide math and candidate collection (C4, rulings 2–6, 12, 14).
 */
import { canRender, decodeStroke, strokeBounds } from '@/ink';
import { inflate, union, type Rect } from '@/lib/pure/geometry';
import { clampConfig, INPUT_CONFIG } from '../input/config';
import type { HitTestApi, ItemKindRegistry, PagesApi, SelectionGuide } from '../types';

export const PAGE_MARGIN_PT = 24;
export const SNAP_SEARCH_RADIUS_PT = 240;
export const CLUSTER_MERGE_GAP_PT = 8;
export const MAX_SNAP_CANDIDATE_BOXES = 48;
export const PAGE_MARGIN_TOLERANCE_PT = 0.5;
export const MIN_RESIZE_SCALE = 0.05;

const TIE_EPS = 1e-9;

export interface PageMarginGeometry {
  readonly active: boolean;
  readonly baseWidthPt: number;
  readonly totalWidthPt: number;
  readonly heightPt: number;
  readonly marginWidthPt: number;
  readonly dividerXPt: number;
}

export interface PageMarginInput {
  readonly size: { readonly w: number; readonly h: number };
  readonly template: unknown;
}

/** Engine-local copy of `getPageMarginGeometry` (`src/features/templates/sizes.ts`), pinned by `guidesMargin.test.ts`. */
export function getPageMarginGeometry(page: PageMarginInput): PageMarginGeometry {
  const rec =
    typeof page.template === 'object' && page.template !== null
      ? (page.template as Record<string, unknown>)
      : null;
  const base =
    rec?.marginRight50 === true &&
    typeof rec.baseWidthPt === 'number' &&
    Number.isFinite(rec.baseWidthPt) &&
    rec.baseWidthPt > 0 &&
    Math.abs(page.size.w - rec.baseWidthPt * 1.5) <= PAGE_MARGIN_TOLERANCE_PT
      ? rec.baseWidthPt
      : null;
  const { w, h } = page.size;
  return base !== null
    ? {
        active: true,
        baseWidthPt: base,
        totalWidthPt: w,
        heightPt: h,
        marginWidthPt: w - base,
        dividerXPt: base,
      }
    : {
        active: false,
        baseWidthPt: w,
        totalWidthPt: w,
        heightPt: h,
        marginWidthPt: 0,
        dividerXPt: w,
      };
}

/** Page-space snap threshold at camera `zoom`: `selectionSnapPt / zoom`, clamped to 1–12 pt (C4 ruling 2). */
export function snapThresholdPt(zoom: number): number {
  return clampConfig(
    'selectionSnapPt',
    INPUT_CONFIG.selectionSnapPt.value / (Number.isFinite(zoom) && zoom > 0 ? zoom : 1),
  );
}

export interface SnapLine {
  readonly at: number;
  readonly min: number;
  readonly max: number;
  readonly source: 'page' | 'item' | 'stroke';
  /** 0 = page centre, 1 = item/cluster centre, 2 = edge/margin. Lower wins. */
  readonly priority: 0 | 1 | 2;
}

export interface SnapCandidates {
  readonly x: readonly SnapLine[];
  readonly y: readonly SnapLine[];
}

export const EMPTY_SNAP_CANDIDATES: SnapCandidates = Object.freeze({
  x: Object.freeze([]),
  y: Object.freeze([]),
});

export interface CollectSnapCandidatesInput {
  readonly pageId: string;
  readonly startBox: Rect;
  readonly pages: PagesApi;
  readonly hit?: HitTestApi | undefined;
  readonly items?: ItemKindRegistry | undefined;
  readonly excludeStrokeIds?: readonly string[];
  readonly excludeItemIds?: readonly string[];
  readonly includeStartBox?: boolean;
}

export interface SnapMoveResult {
  readonly dx: number;
  readonly dy: number;
  readonly box: Rect;
  readonly guides: readonly SelectionGuide[];
}

export interface SnapEdgeResizeResult {
  readonly box: Rect;
  readonly guides: readonly SelectionGuide[];
}

export interface SnapCornerResizeResult {
  readonly scale: number;
  readonly box: Rect;
  readonly guides: readonly SelectionGuide[];
}

/** Merges overlapping or adjacent rectangles within `gapPt` into connected-component bounding boxes. */
export function mergeStrokeClusters(rects: readonly Rect[], gapPt = CLUSTER_MERGE_GAP_PT): Rect[] {
  const n = rects.length;
  if (n <= 1) return rects.slice();
  const sorted = rects.slice().sort((a, b) => a.x - b.x);
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i += 1) parent[i] = i;

  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) {
      const p = parent[r] ?? r;
      parent[r] = parent[p] ?? p;
      r = p;
    }
    return r;
  };

  for (let i = 0; i < n; i += 1) {
    const a = sorted[i];
    if (a === undefined) continue;
    const aRight = a.x + a.w + gapPt;
    const aBottom = a.y + a.h + gapPt;
    const aTop = a.y - gapPt;
    for (let j = i + 1; j < n; j += 1) {
      const b = sorted[j];
      if (b === undefined || b.x > aRight) break;
      if (b.y <= aBottom && b.y + b.h >= aTop) {
        const ra = find(i);
        const rb = find(j);
        if (ra !== rb) parent[rb] = ra;
      }
    }
  }

  const merged = new Map<number, Rect>();
  for (let i = 0; i < n; i += 1) {
    const r = sorted[i];
    if (r === undefined) continue;
    const root = find(i);
    const cur = merged.get(root);
    merged.set(root, cur === undefined ? r : union(cur, r));
  }
  return [...merged.values()];
}

/** Collects page, item, and nearby stroke/shape snap lines once at drag start (never on pointermove). */
export function collectSnapCandidates(input: CollectSnapCandidatesInput): SnapCandidates {
  const xLines: SnapLine[] = [];
  const yLines: SnapLine[] = [];

  const record = typeof input.pages.record === 'function' ? input.pages.record(input.pageId) : null;
  if (record !== null && record.size.w > 0 && record.size.h > 0) {
    const { w, h } = record.size;
    xLines.push(
      { at: PAGE_MARGIN_PT, min: 0, max: h, source: 'page', priority: 2 },
      { at: w / 2, min: 0, max: h, source: 'page', priority: 0 },
      { at: w - PAGE_MARGIN_PT, min: 0, max: h, source: 'page', priority: 2 },
    );
    const margin = getPageMarginGeometry(record);
    if (margin.active) {
      xLines.push({ at: margin.baseWidthPt, min: 0, max: h, source: 'page', priority: 2 });
    }
    yLines.push(
      { at: PAGE_MARGIN_PT, min: 0, max: w, source: 'page', priority: 2 },
      { at: h / 2, min: 0, max: w, source: 'page', priority: 0 },
      { at: h - PAGE_MARGIN_PT, min: 0, max: w, source: 'page', priority: 2 },
    );
  }

  const boxes: { readonly rect: Rect; readonly source: 'item' | 'stroke' }[] = [];
  const page = typeof input.pages.page === 'function' ? input.pages.page(input.pageId) : null;

  if (page !== null && input.items !== undefined) {
    const excluded = new Set(input.excludeItemIds);
    for (const rec of page.items()) {
      if (page.isDeleted(rec.id) || excluded.has(rec.id)) continue;
      const kind = input.items.get(rec.kind);
      if (kind !== undefined) boxes.push({ rect: kind.bounds(rec), source: 'item' });
    }
  }

  if (page !== null && input.hit !== undefined) {
    const excluded = new Set(input.excludeStrokeIds);
    const freeBoxes: Rect[] = [];
    for (const id of input.hit.strokesInRect(
      input.pageId,
      inflate(input.startBox, SNAP_SEARCH_RADIUS_PT),
    )) {
      if (excluded.has(id)) continue;
      let stroke =
        typeof input.hit.stroke === 'function' ? input.hit.stroke(input.pageId, id) : null;
      if (stroke === null) {
        const bytes = page.stroke(id);
        const decoded = bytes === null ? null : decodeStroke(bytes);
        if (decoded?.ok !== true) continue;
        stroke = decoded.stroke;
      }
      if (!canRender(stroke)) continue;
      const rect = strokeBounds(stroke);
      if (stroke.shape !== undefined) boxes.push({ rect, source: 'stroke' });
      else freeBoxes.push(rect);
    }
    for (const rect of mergeStrokeClusters(freeBoxes, CLUSTER_MERGE_GAP_PT)) {
      boxes.push({ rect, source: 'stroke' });
    }
  }

  if (input.includeStartBox === true) {
    boxes.push({ rect: input.startBox, source: 'stroke' });
  }

  let kept = boxes;
  if (boxes.length > MAX_SNAP_CANDIDATE_BOXES) {
    const cx = input.startBox.x + input.startBox.w / 2;
    const cy = input.startBox.y + input.startBox.h / 2;
    const dist2 = (r: Rect): number => {
      const dx = r.x + r.w / 2 - cx;
      const dy = r.y + r.h / 2 - cy;
      return dx * dx + dy * dy;
    };
    kept = boxes
      .slice()
      .sort((a, b) => dist2(a.rect) - dist2(b.rect))
      .slice(0, MAX_SNAP_CANDIDATE_BOXES);
  }

  for (const { rect: r, source } of kept) {
    const y0 = r.y;
    const y1 = r.y + r.h;
    const x0 = r.x;
    const x1 = r.x + r.w;
    xLines.push(
      { at: x0, min: y0, max: y1, source, priority: 2 },
      { at: x0 + r.w / 2, min: y0, max: y1, source, priority: 1 },
      { at: x1, min: y0, max: y1, source, priority: 2 },
    );
    yLines.push(
      { at: y0, min: x0, max: x1, source, priority: 2 },
      { at: y0 + r.h / 2, min: x0, max: x1, source, priority: 1 },
      { at: y1, min: x0, max: x1, source, priority: 2 },
    );
  }

  return { x: xLines, y: yLines };
}

interface AxisMatch {
  readonly delta: number;
  readonly abs: number;
  readonly line: SnapLine;
}

function findBestMatch(
  positions: readonly number[],
  lines: readonly SnapLine[],
  thresholdPt: number,
  accept?: (line: SnapLine) => boolean,
): AxisMatch | null {
  let best: AxisMatch | null = null;
  for (const line of lines) {
    if (accept !== undefined && !accept(line)) continue;
    for (const pos of positions) {
      const delta = line.at - pos;
      const abs = Math.abs(delta);
      if (abs > thresholdPt) continue;
      if (
        best === null ||
        abs < best.abs - TIE_EPS ||
        (Math.abs(abs - best.abs) <= TIE_EPS && line.priority < best.line.priority)
      ) {
        best = { delta, abs, line };
      }
    }
  }
  return best;
}

function makeGuide(axis: 'x' | 'y', line: SnapLine, box: Rect): SelectionGuide {
  const bMin = axis === 'x' ? box.y : box.x;
  const bMax = axis === 'x' ? box.y + box.h : box.x + box.w;
  return {
    axis,
    at: line.at,
    from: line.source === 'page' ? line.min : Math.min(bMin, line.min),
    to: line.source === 'page' ? line.max : Math.max(bMax, line.max),
    source: line.source,
  };
}

/** Snaps a dragged box's edges and centre independently along x and y (unclamped, C4 ruling 14). */
export function snapBoxMove(
  rawBox: Rect,
  candidates: SnapCandidates,
  thresholdPt: number,
): SnapMoveResult {
  if (!Number.isFinite(thresholdPt) || thresholdPt < 0) {
    return { dx: 0, dy: 0, box: rawBox, guides: [] };
  }
  const bestX = findBestMatch(
    [rawBox.x, rawBox.x + rawBox.w / 2, rawBox.x + rawBox.w],
    candidates.x,
    thresholdPt,
  );
  const bestY = findBestMatch(
    [rawBox.y, rawBox.y + rawBox.h / 2, rawBox.y + rawBox.h],
    candidates.y,
    thresholdPt,
  );
  const dx = bestX?.delta ?? 0;
  const dy = bestY?.delta ?? 0;
  const box: Rect = { x: rawBox.x + dx, y: rawBox.y + dy, w: rawBox.w, h: rawBox.h };
  const guides: SelectionGuide[] = [];
  if (bestX !== null) guides.push(makeGuide('x', bestX.line, box));
  if (bestY !== null) guides.push(makeGuide('y', bestY.line, box));
  return { dx, dy, box, guides };
}

/** Snaps the moving side of an edge resize (selection edges `n`/`e`/`s`/`w` and B5 width pills). */
export function snapBoxEdgeResize(
  rawBox: Rect,
  edge: 'n' | 'e' | 's' | 'w',
  candidates: SnapCandidates,
  thresholdPt: number,
  minSizePt = 0,
): SnapEdgeResizeResult {
  if (!Number.isFinite(thresholdPt) || thresholdPt < 0) {
    return { box: rawBox, guides: [] };
  }
  const horiz = edge === 'e' || edge === 'w';
  const maxSide = edge === 'e' || edge === 's';
  const pos = horiz ? rawBox.x : rawBox.y;
  const len = horiz ? rawBox.w : rawBox.h;
  const fixed = maxSide ? pos : pos + len;
  const moving = maxSide ? pos + len : pos;
  const match = findBestMatch(
    [moving],
    horiz ? candidates.x : candidates.y,
    thresholdPt,
    (line) => (maxSide ? line.at - fixed : fixed - line.at) >= minSizePt - TIE_EPS,
  );
  if (match === null) return { box: rawBox, guides: [] };
  const nextLen = Math.max(minSizePt, maxSide ? match.line.at - fixed : fixed - match.line.at);
  const nextPos = maxSide ? fixed : fixed - nextLen;
  const box: Rect = horiz
    ? { x: nextPos, y: rawBox.y, w: nextLen, h: rawBox.h }
    : { x: rawBox.x, y: nextPos, w: rawBox.w, h: nextLen };
  return { box, guides: [makeGuide(horiz ? 'x' : 'y', match.line, box)] };
}

/** Snaps a uniform corner resize (`nw`/`ne`/`se`/`sw`) on whichever axis has the smaller delta (C4 ruling 14). */
export function snapBoxCornerResize(
  bounds: Rect,
  handle: 'nw' | 'ne' | 'se' | 'sw',
  rawScale: number,
  candidates: SnapCandidates,
  thresholdPt: number,
  minScale = MIN_RESIZE_SCALE,
): SnapCornerResizeResult {
  const ox = handle === 'nw' || handle === 'sw' ? 1 : 0;
  const oy = handle === 'nw' || handle === 'ne' ? 1 : 0;
  const ax = bounds.x + ox * bounds.w;
  const ay = bounds.y + oy * bounds.h;
  const sx = ox === 0 ? 1 : -1;
  const sy = oy === 0 ? 1 : -1;
  const kRaw = Math.max(minScale, rawScale);
  const boxFor = (k: number): Rect => ({
    x: ox === 0 ? ax : ax - k * bounds.w,
    y: oy === 0 ? ay : ay - k * bounds.h,
    w: k * bounds.w,
    h: k * bounds.h,
  });
  if (!Number.isFinite(thresholdPt) || thresholdPt < 0) {
    return { scale: kRaw, box: boxFor(kRaw), guides: [] };
  }
  const bestX =
    bounds.w > 0
      ? findBestMatch(
          [ax + sx * kRaw * bounds.w],
          candidates.x,
          thresholdPt,
          (line) => sx * (line.at - ax) >= minScale * bounds.w - TIE_EPS,
        )
      : null;
  const bestY =
    bounds.h > 0
      ? findBestMatch(
          [ay + sy * kRaw * bounds.h],
          candidates.y,
          thresholdPt,
          (line) => sy * (line.at - ay) >= minScale * bounds.h - TIE_EPS,
        )
      : null;
  if (bestX === null && bestY === null) {
    return { scale: kRaw, box: boxFor(kRaw), guides: [] };
  }
  const pickX =
    bestX !== null &&
    (bestY === null ||
      bestX.abs < bestY.abs - TIE_EPS ||
      (Math.abs(bestX.abs - bestY.abs) <= TIE_EPS && bestX.line.priority <= bestY.line.priority));
  const chosen = pickX ? bestX : bestY;
  if (chosen === null) return { scale: kRaw, box: boxFor(kRaw), guides: [] };
  const k = Math.max(
    minScale,
    pickX ? (sx * (chosen.line.at - ax)) / bounds.w : (sy * (chosen.line.at - ay)) / bounds.h,
  );
  const box = boxFor(k);
  return { scale: k, box, guides: [makeGuide(pickX ? 'x' : 'y', chosen.line, box)] };
}
