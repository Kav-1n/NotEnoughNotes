/**
 * Small React stores and helpers for the selection UI (B3s-fix rulings 7, 8 and 12). `useEngineSnapshot` follows one
 * engine topic, `useVersion` re-renders on every notification of a source with no snapshot of its own (the camera),
 * `useActionsVersion` on every action registry notification (`changed()` included, so `enabled` is re-read),
 * `useWindowSize` on resizes, `useMeasuredSize` when an element's laid-out size changes and `useNaturalSize` when the
 * height a capped, scrolling popup wants changes; `useDismissOnOutside` closes a non-modal popup on a press outside it.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import type { Engine, EngineSnapshots, EngineTopic, Point } from '@/engine';
import type { ActionContext, ActionRegistry } from '@/engine/actions/types';
import type { BarRect, Size } from './placeSelectionBar';

interface Source {
  subscribe(cb: () => void): () => void;
}

/**
 * The only engine runtime members the selection UI reads (B3s-fix ruling 6's named exception): `SelectionActionBar`
 * and `TransformOverlay` assign `engineRuntime(engine)` to this type, so reading anything else fails to compile. A
 * public read-only camera seam replaces it later (KNOWN_ISSUES).
 */
export interface RuntimeView {
  readonly camera: {
    toClient(pageId: string, atPt: Point): Point | null;
    subscribe(cb: () => void): () => void;
  };
  readonly pages: { list(): readonly { readonly id: string }[] };
}

const noop = (): void => undefined;

/**
 * The client-px rectangle of the page-pt rectangle `r` on `pageId`, or `null` when the page is not laid out. Read during
 * render: the caller re-renders on each camera change through `useVersion(camera)`.
 */
export function clientRect(
  camera: RuntimeView['camera'],
  pageId: string,
  r: BarRect,
): BarRect | null {
  const a = camera.toClient(pageId, { x: r.x, y: r.y });
  const z = camera.toClient(pageId, { x: r.x + r.w, y: r.y + r.h });
  if (a === null || z === null) return null;
  return {
    x: Math.min(a.x, z.x),
    y: Math.min(a.y, z.y),
    w: Math.abs(z.x - a.x),
    h: Math.abs(z.y - a.y),
  };
}

/** The engine's snapshot for `topic` (reference-stable while unchanged), re-rendering on each change. */
export function useEngineSnapshot<K extends EngineTopic>(
  engine: Pick<Engine, 'subscribe' | 'getSnapshot'>,
  topic: K,
): EngineSnapshots[K] {
  const subscribe = useCallback((cb: () => void) => engine.subscribe(topic, cb), [engine, topic]);
  const get = useCallback(() => engine.getSnapshot(topic), [engine, topic]);
  return useSyncExternalStore(subscribe, get);
}

/** A counter bumped by each notification of `source`, so the caller re-renders on every one. */
export function useVersion(source: Source | null | undefined): number {
  const store = useMemo(() => {
    const state = { version: 0 };
    return {
      subscribe: (cb: () => void): (() => void) =>
        source?.subscribe(() => {
          state.version += 1;
          cb();
        }) ?? noop,
      get: (): number => state.version,
    };
  }, [source]);
  return useSyncExternalStore(store.subscribe, store.get);
}

/**
 * A counter bumped by every action registry notification: register, unregister and `changed()` (an action's
 * `enabled` may differ). The `list()` identity also catches a registration made before the subscription started.
 */
export function useActionsVersion(actions: Pick<ActionRegistry, 'list' | 'subscribe'>): number {
  const store = useMemo(() => {
    const state = { version: 0, list: actions.list() };
    return {
      subscribe: (cb: () => void): (() => void) =>
        actions.subscribe(() => {
          state.version += 1;
          cb();
        }),
      get: (): number => {
        const list = actions.list();
        if (list !== state.list) {
          state.list = list;
          state.version += 1;
        }
        return state.version;
      },
    };
  }, [actions]);
  return useSyncExternalStore(store.subscribe, store.get);
}

/** Whether `id` is registered and enabled for `ctx`; a throwing `enabled` counts as disabled. */
export function actionEnabled(
  actions: Pick<ActionRegistry, 'get'>,
  id: string,
  ctx: ActionContext,
): boolean {
  const action = actions.get(id);
  if (action === undefined) return false;
  try {
    return action.enabled(ctx);
  } catch {
    return false;
  }
}

/** The window's inner size (client px), re-read on `resize`. */
export function useWindowSize(): Size {
  const store = useMemo(() => {
    const state = { size: { w: window.innerWidth, h: window.innerHeight } };
    return {
      subscribe: (cb: () => void): (() => void) => {
        window.addEventListener('resize', cb);
        return () => {
          window.removeEventListener('resize', cb);
        };
      },
      get: (): Size => {
        if (state.size.w !== window.innerWidth || state.size.h !== window.innerHeight) {
          state.size = { w: window.innerWidth, h: window.innerHeight };
        }
        return state.size;
      },
    };
  }, []);
  return useSyncExternalStore(store.subscribe, store.get);
}

/**
 * The element's laid-out size (`offsetWidth` × `offsetHeight`), measured before paint and again whenever a
 * ResizeObserver reports a change; `null` while inactive. Zero sizes (no layout, as in jsdom) are reported as is.
 */
export function useMeasuredSize(ref: RefObject<HTMLElement | null>, active: boolean): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || el === null) return undefined;
    const measure = (): void => {
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      setSize((prev) => (prev !== null && prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [ref, active]);
  return active ? size : null;
}

// region C6b
/**
 * The element's inline border width (px; C6b T14p), read before paint after every render, as `useNaturalSize`
 * measures, because it follows the contrast setting (the selection bar's 1 pt border is 2 pt with Increase Contrast)
 * and that can change while the element shows without resizing it. `fallback` until read, and in jsdom.
 */
export function useBorderWidth(ref: RefObject<HTMLElement | null>, fallback: number): number {
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const measure = (): void => {
      const next = Number.parseFloat(getComputedStyle(el).borderInlineStartWidth);
      if (Number.isFinite(next)) setWidth((prev) => (prev === next ? prev : next));
    };
    measure();
  });
  return width;
}
// endregion C6b

/**
 * The size a popup wants, for one that is capped to the room beside its anchor and then scrolls (the More menu): its
 * laid-out width, and the height of its first child (the scrolling menu) uncapped, that is the child's whole content
 * plus its borders, held to the child's own CSS `max-height`. Placing by the capped height instead would keep the
 * popup on whichever side capped it first. Measured before paint after every render, and again whenever a
 * ResizeObserver reports a change in the popup, the menu or the menu's children (rows, a late font). jsdom does no
 * layout: there the popup's own `offsetHeight` is the floor.
 */
export function useNaturalSize(ref: RefObject<HTMLElement | null>): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const scroller = el.firstElementChild instanceof HTMLElement ? el.firstElementChild : el;
    const measure = (): void => {
      const borders = scroller.offsetHeight - scroller.clientHeight;
      const cap = Number.parseFloat(getComputedStyle(scroller).maxHeight);
      const wanted = Math.min(
        scroller.scrollHeight + borders,
        Number.isFinite(cap) ? cap : Number.POSITIVE_INFINITY,
      );
      const w = el.offsetWidth;
      const h = Math.max(el.offsetHeight, wanted);
      setSize((prev) => (prev !== null && prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (scroller !== el) observer.observe(scroller);
    for (const child of Array.from(scroller.children)) observer.observe(child);
    return () => {
      observer.disconnect();
    };
  });
  return size;
}

/**
 * Calls `onClose` when a press starts outside every element in `refs` while `open` (capture phase, so it runs
 * before the canvas handles the press). Nothing is stopped or prevented: the press still reaches its target.
 */
export function useDismissOnOutside(
  open: boolean,
  refs: readonly RefObject<HTMLElement | null>[],
  onClose: () => void,
): void {
  const latest = useRef({ refs, onClose });
  useLayoutEffect(() => {
    latest.current = { refs, onClose };
  });
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event: PointerEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (latest.current.refs.some((r) => r.current?.contains(target) === true)) return;
      latest.current.onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);
}
