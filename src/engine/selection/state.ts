/**
 * Selection state (B3s item 1): one selection per engine, on one page. `get()` returns a reference-stable
 * snapshot that only changes when the selection, its geometry, the phase or the filters change.
 */
import { canRender, decodeStroke, strokeBounds, TOOL } from '@/ink';
import type { ItemRecord } from '@/model';
import { createEmitter } from '@/lib/emitter';
import { union, type Rect } from '@/lib/pure/geometry';
import type {
  ExternalSnapSession,
  ItemKindRegistry,
  PagesApi,
  PasteSource,
  Point,
  SelectionApi,
  SelectionGuide,
  SelectionInput,
  SelectionPreview,
  SelectionSnapshot,
  ShapeDraft,
  TapEvent,
  Unsubscribe,
} from '../types';
import {
  collectSnapCandidates,
  rotatedFrameBounds,
  snapBoxEdgeResize,
  snapBoxMove,
  snapThresholdPt,
} from './guides';
import type { SelectionEnv } from './index';
// region C6
import { canFill, isDashable, isFilled, lineStyleOf, type LineStyle } from '@/ink';
// endregion C6

export interface LassoFilters {
  readonly handwriting: boolean;
  readonly typedText: boolean;
  readonly images: boolean;
  // B3x: named exception 5 — Study Tape lasso filter (default true when omitted)
  readonly studyTape?: boolean;
}

export const DEFAULT_LASSO_FILTERS: LassoFilters = Object.freeze({
  handwriting: true,
  typedText: true,
  images: true,
  studyTape: true,
});

export type SelectionPhase = SelectionSnapshot['phase'];

const EMPTY_GUIDES: readonly SelectionGuide[] = Object.freeze([]);

const EMPTY: SelectionSnapshot = Object.freeze({
  empty: true,
  pageId: null,
  strokeIds: Object.freeze([]),
  itemIds: Object.freeze([]),
  bounds: null,
  kinds: Object.freeze([]),
  hasInk: false,
  hasPen: false,
  highlighterOnly: false,
  penWidth: null,
  inkColor: null,
  shape: null,
  phase: 'idle',
  preview: null,
  shapeDraft: null,
  filtersActive: false,
  guides: EMPTY_GUIDES,
  guidesPageId: null,
});

export interface GuidesUpdate {
  readonly pageId: string | null;
  readonly guides: readonly SelectionGuide[];
  readonly point?: Point | undefined;
}

/** The engine-internal side of the selection: everything the tools, claims and actions share. */
export interface SelectionController {
  readonly api: SelectionApi;
  phase(): SelectionPhase;
  setPhase(phase: SelectionPhase): void;
  setPreview(preview: SelectionPreview | null, guides?: GuidesUpdate): void;
  preview(): SelectionPreview | null;
  setShapeDraft(draft: ShapeDraft | null): void;
  setGuides(pageId: string | null, guides: readonly SelectionGuide[], point?: Point): void;
  lassoActive(): boolean;
  setLassoActive(active: boolean): void;
  filters(): LassoFilters;
  setFilters(filters: LassoFilters): void;
  /** Recomputes bounds and drops ids that no longer exist (after undo, remote edits, deletes). */
  refresh(): void;
  /** The install's env, bound by `installSelection` so engine extensions can share it. */
  bindEnv(env: SelectionEnv): void;
  env(): SelectionEnv | null;
  /** The running claim's abort, set when a claim starts and cleared when it ends (Escape cancels through it). */
  setActiveCancel(fn: (() => void) | null): void;
  /** The shape node armed for a second-tap move (WCAG 2.5.7), else null. */
  armedVertex(): number | null;
  setArmedVertex(index: number | null): void;
  /** Aborts the running claim, if any; true when one was aborted. */
  cancelActive(): boolean;
  setAnnouncer(fn: (message: string) => void): void;
  announce(message: string): void;
  tapHandlers(): readonly ((tap: TapEvent) => boolean)[];
  pasteSources(): readonly PasteSource[];
  destroy(): void;
}

const controllers = new WeakMap<SelectionApi, SelectionController>();

/** The controller behind a `SelectionApi` made by `createSelectionState`, else `undefined` (the engine stub). */
export function controllerFor(api: SelectionApi): SelectionController | undefined {
  return controllers.get(api);
}

export interface SelectionStateDeps {
  readonly pages: PagesApi;
  readonly items: ItemKindRegistry;
  readonly onChange: () => void;
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

function sameGuides(
  a: readonly SelectionGuide[] | undefined,
  b: readonly SelectionGuide[] | undefined,
): boolean {
  const la = a ?? EMPTY_GUIDES;
  const lb = b ?? EMPTY_GUIDES;
  return (
    la.length === lb.length &&
    la.every((ga, i) => {
      const gb = lb[i];
      return (
        ga.axis === gb?.axis &&
        ga.at === gb.at &&
        ga.from === gb.from &&
        ga.to === gb.to &&
        ga.source === gb.source
      );
    })
  );
}

export function createSelectionState(deps: SelectionStateDeps): SelectionController {
  const changed = createEmitter();
  const tapHandlers: ((tap: TapEvent) => boolean)[] = [];
  const pasteSources: PasteSource[] = [];
  let input = { pageId: null as string | null, strokeIds: [] as string[], itemIds: [] as string[] };
  let phase: SelectionPhase = 'idle';
  let preview: SelectionPreview | null = null;
  let shapeDraft: ShapeDraft | null = null;
  let guides: readonly SelectionGuide[] = EMPTY_GUIDES;
  let guidesPageId: string | null = null;
  let lastSnapX: number | null = null;
  let lastSnapY: number | null = null;
  let lassoActive = false;
  let filters = DEFAULT_LASSO_FILTERS;
  let snapshot: SelectionSnapshot = EMPTY;
  let bound: SelectionEnv | null = null;
  let announcer: (message: string) => void = () => undefined;
  let activeCancel: (() => void) | null = null;
  let armed: number | null = null;

  const compute = (): SelectionSnapshot => {
    const { pageId } = input;
    const page = pageId === null ? null : deps.pages.page(pageId);
    let strokeIds = input.strokeIds;
    let itemIds = input.itemIds;
    let bounds: Rect | null = null;
    let hasInk = false;
    let hasPen = false;
    let highlighterOnly = false;
    let penWidth: number | null = null;
    let inkColor: string | null = null;
    let shape: SelectionSnapshot['shape'] = null;
    // region C6
    // C6 item 11: how many selected strokes can fill and do, and the line styles of the dashable ones.
    let fillable = 0;
    let filledCount = 0;
    const lineStyles = new Set<LineStyle>();
    // endregion C6
    const kinds = new Set<string>();
    if (page !== null) {
      const live = new Set(page.strokeIds());
      const strokes: {
        id: string;
        rect: Rect;
        shape: SelectionSnapshot['shape'];
        tool: number;
        width: number;
        color: string;
      }[] = [];
      for (const id of strokeIds) {
        const bytes = live.has(id) ? page.stroke(id) : null;
        const decoded = bytes === null ? null : decodeStroke(bytes);
        if (decoded?.ok === true && canRender(decoded.stroke)) {
          strokes.push({
            id,
            rect: strokeBounds(decoded.stroke),
            shape: decoded.stroke.shape ?? null,
            tool: decoded.stroke.tool,
            width: decoded.stroke.style.width,
            color: decoded.stroke.style.color.slice(0, 7),
          });
          // region C6
          if (canFill(decoded.stroke)) {
            fillable += 1;
            if (isFilled(decoded.stroke)) filledCount += 1;
          }
          if (isDashable(decoded.stroke.tool)) lineStyles.add(lineStyleOf(decoded.stroke));
          // endregion C6
        }
      }
      const items = itemIds
        .map((id) => page.item(id))
        .filter((rec): rec is ItemRecord => rec !== null && !page.isDeleted(rec.id));
      strokeIds = strokes.map((s) => s.id);
      itemIds = items.map((rec) => rec.id);
      for (const s of strokes) {
        bounds = bounds === null ? s.rect : union(bounds, s.rect);
        hasInk = true;
      }
      for (const rec of items) {
        const kind = deps.items.get(rec.kind);
        if (kind !== undefined) {
          const rect = kind.bounds(rec);
          bounds = bounds === null ? rect : union(bounds, rect);
          kinds.add(rec.kind);
        }
      }
      highlighterOnly = strokes.length > 0 && strokes.every((s) => s.tool === TOOL.highlighter);
      const firstPen = strokes.find((s) => isPen(s.tool));
      hasPen = firstPen !== undefined;
      penWidth = firstPen?.width ?? null;
      // The strokes `selection.recolor` changes: the pens when any is selected, else every stroke (highlighters).
      const recolored = strokes.filter((s) => !hasPen || isPen(s.tool));
      const first = recolored[0]?.color;
      inkColor = first !== undefined && recolored.every((s) => s.color === first) ? first : null;
      if (strokes.length === 1 && items.length === 0) {
        shape = strokes[0]?.shape ?? null;
      }
    } else {
      strokeIds = [];
      itemIds = [];
    }
    const empty = strokeIds.length === 0 && itemIds.length === 0;
    if (empty && phase !== 'lasso') {
      phase = 'idle';
    }
    const filtersActive = !(
      filters.handwriting &&
      filters.typedText &&
      filters.images &&
      (filters.studyTape ?? true) // B3x: named exception 5
    );
    if (empty) {
      return phase === EMPTY.phase &&
        !filtersActive &&
        preview === null &&
        shapeDraft === null &&
        guides.length === 0 &&
        guidesPageId === null
        ? EMPTY
        : Object.freeze({
            ...EMPTY,
            phase,
            filtersActive,
            preview,
            shapeDraft,
            guides,
            guidesPageId,
          });
    }
    return Object.freeze({
      empty: false,
      pageId,
      strokeIds: Object.freeze(strokeIds),
      itemIds: Object.freeze(itemIds),
      bounds,
      kinds: Object.freeze([...kinds]),
      hasInk,
      hasPen,
      highlighterOnly,
      penWidth,
      inkColor,
      // region C6
      fill:
        fillable === 0
          ? null
          : filledCount === 0
            ? 'none'
            : filledCount === fillable
              ? 'all'
              : 'some',
      lineStyle: lineStyles.size > 1 ? 'mixed' : ([...lineStyles][0] ?? null),
      // endregion C6
      shape,
      phase,
      preview,
      shapeDraft,
      filtersActive,

      guides,
      guidesPageId,
    });
  };

  const same = (a: SelectionSnapshot, b: SelectionSnapshot): boolean =>
    a.empty === b.empty &&
    a.pageId === b.pageId &&
    a.phase === b.phase &&
    a.preview === b.preview &&
    a.shapeDraft === b.shapeDraft &&
    a.hasInk === b.hasInk &&
    a.hasPen === b.hasPen &&
    a.highlighterOnly === b.highlighterOnly &&
    a.penWidth === b.penWidth &&
    a.inkColor === b.inkColor &&
    // region C6
    (a.fill ?? null) === (b.fill ?? null) &&
    (a.lineStyle ?? null) === (b.lineStyle ?? null) &&
    // endregion C6
    a.filtersActive === b.filtersActive &&
    a.shape === b.shape &&
    sameIds(a.strokeIds, b.strokeIds) &&
    sameIds(a.itemIds, b.itemIds) &&
    sameIds(a.kinds, b.kinds) &&
    JSON.stringify(a.bounds) === JSON.stringify(b.bounds) &&
    a.guidesPageId === b.guidesPageId &&
    sameGuides(a.guides, b.guides);

  const publish = (): void => {
    const next = compute();
    input = {
      pageId: next.pageId,
      strokeIds: [...next.strokeIds],
      itemIds: [...next.itemIds],
    };
    if (same(snapshot, next)) {
      return;
    }
    snapshot = next;
    changed.emit();
    deps.onChange();
  };

  const set = (selection: SelectionInput): void => {
    input = {
      pageId: selection.pageId,
      strokeIds: [...selection.strokeIds],
      itemIds: [...selection.itemIds],
    };
    publish();
  };

  const updateGuidesState = (
    nextPageId: string | null,
    nextGuides: readonly SelectionGuide[],
    point?: Point,
  ): boolean => {
    if (nextPageId === null || nextGuides.length === 0) {
      lastSnapX = null;
      lastSnapY = null;
      if (guides.length === 0 && guidesPageId === null) return false;
      guides = EMPTY_GUIDES;
      guidesPageId = null;
      return true;
    }
    const xGuide = nextGuides.find((g) => g.axis === 'x');
    const yGuide = nextGuides.find((g) => g.axis === 'y');
    const nextX = xGuide?.at ?? null;
    const nextY = yGuide?.at ?? null;
    const enteredX = nextX !== null && nextX !== lastSnapX;
    const enteredY = nextY !== null && nextY !== lastSnapY;
    lastSnapX = nextX;
    lastSnapY = nextY;
    if ((enteredX || enteredY) && bound?.haptic !== undefined) {
      const pt =
        point ??
        (xGuide !== undefined && yGuide !== undefined
          ? { x: xGuide.at, y: yGuide.at }
          : xGuide !== undefined
            ? { x: xGuide.at, y: (xGuide.from + xGuide.to) / 2 }
            : yGuide !== undefined
              ? { x: (yGuide.from + yGuide.to) / 2, y: yGuide.at }
              : null);
      if (pt !== null) bound.haptic('alignment', pt);
    }
    if (guidesPageId === nextPageId && sameGuides(guides, nextGuides)) return false;
    guides = Object.freeze([...nextGuides]);
    guidesPageId = nextPageId;
    return true;
  };

  const applyGuides = (
    nextPageId: string | null,
    nextGuides: readonly SelectionGuide[],
    point?: Point,
  ): void => {
    if (updateGuidesState(nextPageId, nextGuides, point)) publish();
  };

  const beginExternalSnap = (
    pageId: string,
    startBox: Rect,
    excludeItemIds: readonly string[],
  ): ExternalSnapSession | null => {
    const env = bound;
    if (env === null || env.device?.smartGuides === false) return null;
    const candidates = collectSnapCandidates({
      pageId,
      startBox,
      pages: env.pages,
      hit: env.hit,
      items: env.items,
      excludeItemIds,
    });
    return {
      snap(frame, kind, opts) {
        if (env.device?.smartGuides === false || (kind === 'move' ? opts.shiftKey : opts.altKey)) {
          applyGuides(pageId, []);
          return frame;
        }
        const thresholdPt = snapThresholdPt(env.camera.zoom());
        if (kind === 'move') {
          const snapped = snapBoxMove(rotatedFrameBounds(frame), candidates, thresholdPt);
          const next = { ...frame, x: frame.x + snapped.dx, y: frame.y + snapped.dy };
          const pt =
            opts.point !== undefined
              ? { x: opts.point.x + snapped.dx, y: opts.point.y + snapped.dy }
              : { x: next.x + next.w / 2, y: next.y + next.h / 2 };
          applyGuides(pageId, snapped.guides, pt);
          return next;
        }
        if (frame.rot === 0) {
          const edge = kind === 'end' ? 'e' : 'w';
          const snapped = snapBoxEdgeResize(
            { x: frame.x, y: frame.y, w: frame.w, h: frame.h },
            edge,
            candidates,
            thresholdPt,
            opts.minWidthPt ?? 0,
          );
          const next = { ...frame, x: snapped.box.x, w: snapped.box.w };
          const edgeX = edge === 'e' ? next.x + next.w : next.x;
          applyGuides(pageId, snapped.guides, { x: edgeX, y: next.y + next.h / 2 });
          return next;
        }
        applyGuides(pageId, []);
        return frame;
      },
      end() {
        applyGuides(null, []);
      },
    };
  };

  const api: SelectionApi = {
    get: () => snapshot,
    set,
    clear: () => {
      lastSnapX = null;
      lastSnapY = null;
      guides = EMPTY_GUIDES;
      guidesPageId = null;
      set({ empty: true, pageId: null, strokeIds: [], itemIds: [] });
    },
    toMeta: () => ({
      pageId: input.pageId,
      strokeIds: [...input.strokeIds],
      itemIds: [...input.itemIds],
    }),
    restore: (meta) => {
      const m = meta as Partial<{ pageId: unknown; strokeIds: unknown; itemIds: unknown }> | null;
      if (
        m === null ||
        typeof m !== 'object' ||
        typeof m.pageId !== 'string' ||
        !Array.isArray(m.strokeIds) ||
        !Array.isArray(m.itemIds)
      ) {
        set({ empty: true, pageId: null, strokeIds: [], itemIds: [] });
        return;
      }
      set({
        empty: false,
        pageId: m.pageId,
        strokeIds: m.strokeIds.filter((id): id is string => typeof id === 'string'),
        itemIds: m.itemIds.filter((id): id is string => typeof id === 'string'),
      });
    },
    subscribe: (cb) => changed.subscribe(cb),
    registerPasteSource: (source): Unsubscribe => {
      pasteSources.push(source);
      return () => {
        const i = pasteSources.indexOf(source);
        if (i >= 0) {
          pasteSources.splice(i, 1);
        }
      };
    },
    registerTapHandler: (handler): Unsubscribe => {
      tapHandlers.unshift(handler);
      return () => {
        const i = tapHandlers.indexOf(handler);
        if (i >= 0) {
          tapHandlers.splice(i, 1);
        }
      };
    },
    renderSelection: (ids, scale) =>
      bound === null
        ? Promise.reject(new Error('selection env is not bound'))
        : bound.renderSelection(ids, scale),
    setExternalGuides: (pageId, next, point) => {
      applyGuides(pageId, next, point);
    },
    beginExternalSnap,
  };

  const controller: SelectionController = {
    api,
    phase: () => phase,
    setPhase: (next) => {
      phase = next;
      if (next !== 'shape') {
        armed = null;
      }
      publish();
    },
    setPreview: (next, guidesUpdate) => {
      preview = next;
      if (guidesUpdate !== undefined) {
        updateGuidesState(guidesUpdate.pageId, guidesUpdate.guides, guidesUpdate.point);
      }
      publish();
    },
    setShapeDraft: (next) => {
      shapeDraft = next;
      publish();
    },
    setGuides: applyGuides,
    preview: () => preview,
    lassoActive: () => lassoActive,
    setLassoActive: (active) => {
      lassoActive = active;
    },
    filters: () => filters,
    setFilters: (next) => {
      filters = next;
      publish();
    },
    refresh: publish,
    bindEnv: (e) => {
      bound = e;
    },
    env: () => bound,
    armedVertex: () => armed,
    setArmedVertex: (index) => {
      armed = index;
    },
    setActiveCancel: (fn) => {
      activeCancel = fn;
    },
    cancelActive: () => {
      const fn = activeCancel;
      if (fn === null) {
        return false;
      }
      activeCancel = null;
      fn();
      return true;
    },
    setAnnouncer: (fn) => {
      announcer = fn;
    },
    announce: (message) => {
      announcer(message);
    },
    tapHandlers: () => tapHandlers,
    pasteSources: () => pasteSources,
    destroy: () => {
      controllers.delete(api);
    },
  };
  controllers.set(api, controller);
  return controller;
}

/** Pen strokes: every tool except highlighter and tape. */
export function isPen(tool: number): boolean {
  return tool !== TOOL.highlighter && tool !== TOOL.tape;
}

/** Whether a stroke counts as handwriting for the lasso filter (every tool except tape, D3). */
export function isHandwriting(tool: number): boolean {
  return tool !== TOOL.tape;
}
