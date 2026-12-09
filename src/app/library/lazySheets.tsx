import {
  type ComponentProps,
  type ComponentType,
  createElement,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
} from 'react';
import { showToast } from '../status/toasts';
import type { NewNotebookSheet as NewNotebookSheetImpl } from './NewNotebookSheet';
import type {
  MoveSheet as MoveSheetImpl,
  NameSheet as NameSheetImpl,
  TagsSheet as TagsSheetImpl,
} from './OperationSheet';
import type { SmartViewSheet as SmartViewSheetImpl } from './smartViews/SmartViewSheet';

/** Every library sheet closes through `close` (the operation sheets) or `onClose` (the smart view sheet). */
interface ClosableSheetProps {
  readonly close?: () => void;
  readonly onClose?: () => void;
}

/**
 * Whether a chunk's export is something React can render: a function component, or a `memo`/`forwardRef` object. An
 * import whose `vite:preloadError` was prevented resolves `undefined` instead of rejecting (T9a).
 */
function isComponent(value: unknown): boolean {
  return (
    typeof value === 'function' ||
    (typeof value === 'object' && value !== null && '$$typeof' in value)
  );
}

/**
 * Library sheets are separate chunks (P1 slice B): they are not needed for the library's first paint. `warmLibrarySheets`
 * fetches them at idle after the first render, so by the time a user opens one the chunk is loaded and the wrapper renders
 * the real sheet in the same render as the panel state change (same frame, animation and focus handling as a static import).
 * A cold open (offline cache miss, idle not yet run) renders nothing for the instant it takes to load, then the sheet.
 * A load that fails (a rejection, or a result that is not a component) resets so the next attempt retries; a cold open
 * whose load fails closes its panel and shows `library.operationFailed`, so it never opens by itself later and the next
 * tap remounts and retries (T9a).
 */
function lazySheet<P extends ClosableSheetProps>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<boolean> | null = null;

  /** Resolves `true` once the sheet is loaded, `false` when this attempt failed (the next call loads again). */
  const warm = (): Promise<boolean> => {
    if (loaded !== null) return Promise.resolve(true);
    pending ??= load().then(
      (component: unknown) => {
        if (!isComponent(component)) {
          pending = null;
          return false;
        }
        loaded = component as ComponentType<P>;
        return true;
      },
      () => {
        pending = null;
        return false;
      },
    );
    return pending;
  };

  function LazySheet(props: P) {
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    const closeRef = useRef(props.close ?? props.onClose);
    useLayoutEffect(() => {
      closeRef.current = props.close ?? props.onClose;
    });
    useEffect(() => {
      if (loaded !== null) return undefined;
      let live = true;
      void warm().then((ok) => {
        if (!live) return;
        if (ok) {
          rerender();
          return;
        }
        showToast({ key: 'library.operationFailed', tone: 'danger' });
        closeRef.current?.();
      });
      return () => {
        live = false;
      };
    }, []);
    return loaded === null
      ? null
      : createElement(
          loaded as ComponentType<Record<string, unknown>>,
          props as Record<string, unknown>,
        );
  }
  return { LazySheet, warm };
}

const newNotebook = lazySheet<ComponentProps<typeof NewNotebookSheetImpl>>(() =>
  import('./NewNotebookSheet').then((m) => m.NewNotebookSheet),
);
const name = lazySheet<ComponentProps<typeof NameSheetImpl>>(() =>
  import('./OperationSheet').then((m) => m.NameSheet),
);
const move = lazySheet<ComponentProps<typeof MoveSheetImpl>>(() =>
  import('./OperationSheet').then((m) => m.MoveSheet),
);
const tags = lazySheet<ComponentProps<typeof TagsSheetImpl>>(() =>
  import('./OperationSheet').then((m) => m.TagsSheet),
);
const smartView = lazySheet<ComponentProps<typeof SmartViewSheetImpl>>(() =>
  import('./smartViews/SmartViewSheet').then((m) => m.SmartViewSheet),
);

export const NewNotebookSheet = newNotebook.LazySheet;
export const NameSheet = name.LazySheet;
export const MoveSheet = move.LazySheet;
export const TagsSheet = tags.LazySheet;
export const SmartViewSheet = smartView.LazySheet;

/** Loads every sheet chunk. Resolves when all are loaded or failed (a failed one loads again on the next attempt). */
export function warmLibrarySheets(): Promise<unknown> {
  return Promise.all([newNotebook.warm(), name.warm(), move.warm(), tags.warm(), smartView.warm()]);
}

/**
 * Warms the sheets when the browser is idle, and again each time the network comes back, since a warm-up that failed
 * offline leaves the sheets cold (T9a); loaded sheets make that a no-op. Returns a cancel function.
 */
export function warmLibrarySheetsWhenIdle(): () => void {
  const warmAgain = (): void => {
    void warmLibrarySheets();
  };
  window.addEventListener('online', warmAgain);
  if (typeof globalThis.requestIdleCallback === 'function') {
    const id = globalThis.requestIdleCallback(warmAgain, { timeout: 4000 });
    return () => {
      globalThis.cancelIdleCallback(id);
      window.removeEventListener('online', warmAgain);
    };
  }
  const id = setTimeout(warmAgain, 1500);
  return () => {
    clearTimeout(id);
    window.removeEventListener('online', warmAgain);
  };
}
