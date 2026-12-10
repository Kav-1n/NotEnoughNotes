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
// endregion C3
// region C6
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
// endregion C3

// region C6
// endregion C6
