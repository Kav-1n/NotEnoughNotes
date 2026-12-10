/** Pure-ish selection operations: each write is ONE `pages.edit` run (one undo step). */
import {
  bakeTransform,
  canRender,
  decodeStroke,
  encodeStroke,
  lassoAreaFraction,
  lassoSelectsStroke,
  TOOL, // B3x: named exception 5
  type StrokeData,
} from '@/ink';
import type { Matrix, Point, Rect } from '@/lib/pure/geometry';
import type { ItemRecord, PageAccessor } from '@/model';
import { duplicateSelectionAtDelta, type PasteResult } from './clipboard';
import { TAP_TOLERANCE_PT } from './constants';
import { isHandwriting, isPen, type LassoFilters, type SelectionController } from './state';
import { selectionStrings } from './strings';
import type { SelectionSnapshot } from '../types';
import type { SelectionEnv } from './index';
// region C3
import { arrowKit, shapeSamples, type ArrowHeads, type ArrowKit, type ArrowParts } from '@/ink';
// endregion C3
// region C6
import {
  canFill,
  fillPolygon,
  isDashable,
  pointInPolygon,
  withFill,
  withLineStyle,
  type LineStyle,
} from '@/ink';
// endregion C6

export const LASSO_AREA_FRACTION = 0.5;

export function rectQuad(r: Rect): Point[] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x + r.w, y: r.y + r.h },
    { x: r.x, y: r.y + r.h },
  ];
}

function itemAllowed(kind: string, filters: LassoFilters): boolean {
  return kind === 'text' ? filters.typedText : filters.images;
}

function pathBounds(path: readonly Point[]): Rect {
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
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** What a closed lasso `path` (page pt) selects on `pageId`: ink by B1a's 60% rule, items by area (D3 strokes never). */
export function lassoHits(
  env: SelectionEnv,
  pageId: string,
  path: readonly Point[],
  filters: LassoFilters,
): { strokeIds: string[]; itemIds: string[] } {
  const page = env.pages.page(pageId);
  const strokeIds: string[] = [];
  const itemIds: string[] = [];
  if (page === null || path.length < 3) {
    return { strokeIds, itemIds };
  }
  const studyTape = filters.studyTape ?? true; // B3x: named exception 5
  if (filters.handwriting || studyTape) {
    const near = new Set(env.hit.strokesInRect(pageId, pathBounds(path)));
    for (const id of page.strokeIds()) {
      if (!near.has(id)) {
        continue;
      }
      const stroke = env.hit.stroke(pageId, id);
      if (stroke === null || !canRender(stroke)) {
        continue;
      }
      // B3x: named exception 5 — Study Tape uses studyTape filter; Handwriting excludes tool 6.
      if (stroke.tool === TOOL.tape) {
        if (!studyTape) continue;
      } else if (!filters.handwriting || !isHandwriting(stroke.tool)) {
        continue;
      }
      if (lassoSelectsStroke(path, stroke)) {
        strokeIds.push(id);
      }
    }
  }
  for (const item of page.items()) {
    if (page.isDeleted(item.id) || !itemAllowed(item.kind, filters)) {
      continue;
    }
    const kind = env.items.get(item.kind);
    if (
      kind !== undefined &&
      lassoAreaFraction(path, rectQuad(kind.bounds(item))) >= LASSO_AREA_FRACTION
    ) {
      itemIds.push(item.id);
    }
  }
  return { strokeIds, itemIds };
}

/** Tap hit-test: top-most item first, else top-most valid, non-tape stroke. */
export function hitAt(
  env: SelectionEnv,
  pageId: string,
  at: Point,
): { itemId: string | null; strokeId: string | null } {
  const item = env.hit
    .itemsAt(pageId, at, TAP_TOLERANCE_PT)
    .find((rec) => env.items.get(rec.kind) !== undefined);
  if (item !== undefined) {
    return { itemId: item.id, strokeId: null };
  }
  for (const id of env.hit.strokesAt(pageId, at, TAP_TOLERANCE_PT)) {
    const stroke = env.hit.stroke(pageId, id);
    if (stroke !== null && canRender(stroke)) {
      return { itemId: null, strokeId: id };
    }
  }
  // region C6
  // C6 item 5: once no item and no outline is hit, a tap inside a filled shape selects it, topmost first.
  for (const id of env.hit.strokesInRect(pageId, { x: at.x, y: at.y, w: 0, h: 0 })) {
    const stroke = env.hit.stroke(pageId, id);
    const polygon = stroke !== null && canRender(stroke) ? fillPolygon(stroke) : null;
    if (polygon !== null && pointInPolygon(at, polygon)) {
      return { itemId: null, strokeId: id };
    }
  }
  // endregion C6
  return { itemId: null, strokeId: null };
}

function decode(bytes: Uint8Array | null): StrokeData | null {
  if (bytes === null) {
    return null;
  }
  const r = decodeStroke(bytes);
  return r.ok && canRender(r.stroke) ? r.stroke : null;
}

/** Writes `m` into the selected strokes (same ids) and items of `page`. The caller owns the history run. */
export function bakeSelectionInto(
  env: SelectionEnv,
  page: PageAccessor,
  sel: Pick<SelectionSnapshot, 'strokeIds' | 'itemIds'>,
  m: Matrix,
): void {
  for (const id of sel.strokeIds) {
    const stroke = decode(page.stroke(id));
    if (stroke !== null) {
      page.setStroke(id, encodeStroke(bakeTransform(stroke, m)));
    }
  }
  for (const id of sel.itemIds) {
    const rec: ItemRecord | null = page.item(id);
    const kind = rec === null ? undefined : env.items.get(rec.kind);
    if (rec !== null && kind !== undefined) {
      page.updateItem(id, kind.transform(rec, m));
    }
  }
}

/** Bakes `m` into every selected stroke (same ids) and routes items through `ItemKind.transform`, in ONE run. */
export function applyMatrixToSelection(
  env: SelectionEnv,
  ctrl: SelectionController,
  m: Matrix,
  label: string,
): boolean {
  const sel = ctrl.api.get();
  if (sel.empty || sel.pageId === null) {
    return false;
  }
  const res = env.pages.edit(sel.pageId, label, (page) => {
    bakeSelectionInto(env, page, sel, m);
    return true;
  });
  ctrl.refresh();
  return res !== null;
}

export function deleteSelection(
  env: SelectionEnv,
  ctrl: SelectionController,
  label: string,
): boolean {
  const sel = ctrl.api.get();
  if (sel.empty || sel.pageId === null) {
    return false;
  }
  const res = env.pages.edit(sel.pageId, label, (page) => {
    for (const id of sel.strokeIds) {
      page.deleteStroke(id);
    }
    for (const id of sel.itemIds) {
      page.deleteItem(id);
    }
    return true;
  });
  if (res !== null) {
    ctrl.api.clear();
  }
  return res !== null;
}

/** Recolours ink strokes only (never tape); a mixed selection changes pens only. */
export function recolorSelection(
  env: SelectionEnv,
  ctrl: SelectionController,
  color: string,
  label: string,
): boolean {
  const pensOnly = ctrl.api.get().hasPen;
  return restyle(
    env,
    ctrl,
    label,
    (s) => ({ ...s.style, color: color.slice(0, 7) + s.style.color.slice(7) }),
    (s) => !pensOnly || isPen(s.tool),
  );
}

export function reweightSelection(
  env: SelectionEnv,
  ctrl: SelectionController,
  width: number,
  label: string,
): boolean {
  // region C3
  // C3 item 7: a selection holding an arrow re-weights in one run that also rebuilds its heads.
  const arrowResult = reweightWithArrows(env, ctrl, width, label);
  if (arrowResult !== null) {
    return arrowResult;
  }
  // endregion C3
  return restyle(
    env,
    ctrl,
    label,
    (s) => ({ ...s.style, width }),
    (s) => isPen(s.tool),
  );
}

function restyle(
  env: SelectionEnv,
  ctrl: SelectionController,
  label: string,
  style: (s: StrokeData) => StrokeData['style'],
  applies: (s: StrokeData) => boolean,
): boolean {
  const sel = ctrl.api.get();
  if (sel.empty || sel.pageId === null || !sel.hasInk) {
    return false;
  }
  const res = env.pages.edit(sel.pageId, label, (page) => {
    let changed = 0;
    for (const id of sel.strokeIds) {
      const stroke = decode(page.stroke(id));
      if (stroke !== null && canRender(stroke) && applies(stroke)) {
        page.setStroke(id, encodeStroke({ ...stroke, style: style(stroke) }));
        changed += 1;
      }
    }
    return changed;
  });
  ctrl.refresh();
  return res !== null && res.value > 0;
}

export function selectAll(env: SelectionEnv, ctrl: SelectionController, pageId: string): void {
  const page = env.pages.page(pageId);
  if (page === null) {
    return;
  }
  const strokeIds = page.strokeIds().filter((id) => {
    const s = env.hit.stroke(pageId, id);
    return s !== null && canRender(s);
  });
  const itemIds = page
    .items()
    .filter((rec) => !page.isDeleted(rec.id) && env.items.get(rec.kind) !== undefined)
    .map((rec) => rec.id);
  ctrl.api.set({ empty: strokeIds.length + itemIds.length === 0, pageId, strokeIds, itemIds });
}

/** Duplicates the active selection at page-pt delta `(dx, dy)` in ONE `pages.edit` step (C8 Option-drag). */
export function commitDuplicateAtDelta(
  env: SelectionEnv,
  ctrl: SelectionController,
  dx: number,
  dy: number,
  label?: string,
): Promise<PasteResult | null> {
  return duplicateSelectionAtDelta(
    env,
    ctrl,
    dx,
    dy,
    selectionStrings(env.strings),
    (m) => {
      ctrl.announce(m);
    },
    label,
  );
}

// region C3
/** The parsed arrow form of a stroke with at least one head, else null. */
function headedArrow(kit: ArrowKit, stroke: StrokeData): ArrowParts | null {
  const parts = stroke.shape === undefined ? null : kit.parseArrow(stroke.shape);
  return parts !== null && (parts.heads.start || parts.heads.end) ? parts : null;
}

/**
 * C3 item 7: `reweightSelection` when the selection holds an arrow (a pen stroke with a head):
 * every pen stroke takes `width` as `restyle` would, and each arrow is rebuilt with heads sized
 * for it, all in ONE run. `null` when the selection holds no arrow or the arrow kit has not loaded
 * (the caller restyles as before C3).
 */
function reweightWithArrows(
  env: SelectionEnv,
  ctrl: SelectionController,
  width: number,
  label: string,
): boolean | null {
  const kit = arrowKit();
  const sel = ctrl.api.get();
  const page = sel.pageId === null ? null : env.pages.page(sel.pageId);
  if (kit === null || sel.empty || sel.pageId === null || !sel.hasInk || page === null) {
    return null;
  }
  const isArrow = (id: string): boolean => {
    const stroke = decode(page.stroke(id));
    return stroke !== null && isPen(stroke.tool) && headedArrow(kit, stroke) !== null;
  };
  if (!sel.strokeIds.some(isArrow)) {
    return null;
  }
  const res = env.pages.edit(sel.pageId, label, (pg) => {
    let changed = 0;
    for (const id of sel.strokeIds) {
      const stroke = decode(pg.stroke(id));
      if (stroke === null || !isPen(stroke.tool)) {
        continue;
      }
      const styled: StrokeData = { ...stroke, style: { ...stroke.style, width } };
      const parts = headedArrow(kit, stroke);
      const rebuilt =
        parts === null
          ? null
          : shapeSamples(kit.withArrowheads(parts.shaft, parts.heads, width), styled);
      pg.setStroke(id, encodeStroke(rebuilt ?? styled));
      changed += 1;
    }
    return changed;
  });
  ctrl.refresh();
  return res !== null && res.value > 0;
}

interface ArrowTarget {
  readonly pageId: string;
  readonly strokeId: string;
  readonly stroke: StrokeData;
  readonly parts: ArrowParts;
}

/** The one selected pen stroke whose fit is a line, polyline or arrow, on a writable page. */
function arrowTarget(
  kit: ArrowKit,
  env: SelectionEnv,
  ctrl: SelectionController,
): ArrowTarget | null {
  const sel = ctrl.api.get();
  const strokeId = sel.strokeIds[0];
  if (
    sel.empty ||
    sel.pageId === null ||
    sel.strokeIds.length !== 1 ||
    sel.itemIds.length !== 0 ||
    strokeId === undefined
  ) {
    return null;
  }
  const stroke = decode(env.pages.page(sel.pageId)?.stroke(strokeId) ?? null);
  const parts = stroke?.shape === undefined ? null : kit.parseArrow(stroke.shape);
  if (stroke === null || parts === null || !isPen(stroke.tool)) {
    return null;
  }
  return { pageId: sel.pageId, strokeId, stroke, parts };
}

/**
 * C3 item 9: the heads of the one selected pen line, polyline or arrow (both false for a plain
 * line or polyline), else null: the arrowhead toggles' checked state, and with a writable page
 * their enabled state. A read-only page still reports its heads, so the toggles show them. Null
 * until the arrow kit loads.
 */
export function selectedArrowheads(
  env: SelectionEnv,
  ctrl: SelectionController,
): ArrowHeads | null {
  const kit = arrowKit();
  return kit === null ? null : (arrowTarget(kit, env, ctrl)?.parts.heads ?? null);
}

/**
 * C3 item 8: turns the `end` head of the one selected pen line, polyline or arrow on or off, heads
 * sized from its width, rewriting the stroke under the same id in ONE run (one Undo step). Removing
 * the last head of a two-vertex shaft writes a line. `false` (and no write) when nothing changes,
 * the head cannot be drawn (a shaft under `minShaftPt`), the page is read-only, the selection
 * is not one such stroke or the arrow kit has not loaded.
 */
export function setArrowhead(
  env: SelectionEnv,
  ctrl: SelectionController,
  end: 'start' | 'end',
  on: boolean,
  label: string,
): boolean {
  const kit = arrowKit();
  if (kit === null || env.status.readOnly()) {
    return false;
  }
  const target = arrowTarget(kit, env, ctrl);
  if (target === null || target.parts.heads[end] === on) {
    return false;
  }
  const { pageId, strokeId, stroke, parts } = target;
  const heads: ArrowHeads = { ...parts.heads, [end]: on };
  const fit = kit.withArrowheads(parts.shaft, heads, stroke.style.width);
  if (kit.parseArrow(fit)?.heads[end] !== on) {
    return false;
  }
  const next = shapeSamples(fit, stroke);
  if (next === null) {
    return false;
  }
  const res = env.pages.edit(pageId, label, (page) => {
    page.setStroke(strokeId, encodeStroke(next));
    return true;
  });
  ctrl.refresh();
  return res !== null;
}
// endregion C3

// region C6
/**
 * Turns the fill on or off on every selected stroke that `canFill` (C6 item 4), in ONE run (one Undo step). False
 * when nothing changes or the page cannot be edited (read-only, closed or history busy).
 */
export function fillSelection(
  env: SelectionEnv,
  ctrl: SelectionController,
  on: boolean,
  label: string,
): boolean {
  return restyleWhereChanged(env, ctrl, label, (s) =>
    canFill(s) ? withFill(s.style, on) : s.style,
  );
}

/** Sets `lineStyle` on every selected dashable stroke (ballpoint, fineliner; C6 item 11) in ONE run. */
export function lineStyleSelection(
  env: SelectionEnv,
  ctrl: SelectionController,
  lineStyle: LineStyle,
  label: string,
): boolean {
  return restyleWhereChanged(env, ctrl, label, (s) =>
    isDashable(s.tool) ? withLineStyle(s.style, lineStyle) : s.style,
  );
}

/** Rewrites only the strokes whose style `next` changes (a new object); no run at all when none does. */
function restyleWhereChanged(
  env: SelectionEnv,
  ctrl: SelectionController,
  label: string,
  next: (s: StrokeData) => StrokeData['style'],
): boolean {
  const sel = ctrl.api.get();
  if (sel.empty || sel.pageId === null || !sel.hasInk) {
    return false;
  }
  const page = env.pages.page(sel.pageId);
  const changes = (p: PageAccessor): { id: string; stroke: StrokeData }[] => {
    const out: { id: string; stroke: StrokeData }[] = [];
    for (const id of sel.strokeIds) {
      const stroke = decode(p.stroke(id));
      if (stroke === null) continue;
      const style = next(stroke);
      if (style !== stroke.style) out.push({ id, stroke: { ...stroke, style } });
    }
    return out;
  };
  if (page === null || changes(page).length === 0) {
    return false;
  }
  const res = env.pages.edit(sel.pageId, label, (p) => {
    const list = changes(p);
    for (const { id, stroke } of list) {
      p.setStroke(id, encodeStroke(stroke));
    }
    return list.length;
  });
  ctrl.refresh();
  return res !== null && res.value > 0;
}
// endregion C6
