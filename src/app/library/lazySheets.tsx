import {
  type ComponentProps,
  type ComponentType,
  createElement,
  useEffect,
  useReducer,
} from 'react';
import type { NewNotebookSheet as NewNotebookSheetImpl } from './NewNotebookSheet';
import type {
  MoveSheet as MoveSheetImpl,
  NameSheet as NameSheetImpl,
  TagsSheet as TagsSheetImpl,
} from './OperationSheet';
import type { SmartViewSheet as SmartViewSheetImpl } from './smartViews/SmartViewSheet';

/**
 * Library sheets are separate chunks (P1 slice B): they are not needed for the library's first paint. `warmLibrarySheets`
 * fetches them at idle after the first render, so by the time a user opens one the chunk is loaded and the wrapper renders
 * the real sheet in the same render as the panel state change (same frame, animation and focus handling as a static import).
 * A cold open (offline cache miss, idle not yet run) renders nothing for the instant it takes to load, then the sheet.
 * A rejected import resets so the next open retries.
 */
function lazySheet<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | null = null;
  let pending: Promise<void> | null = null;

  const warm = (): Promise<void> => {
    if (loaded !== null) return Promise.resolve();
    pending ??= load().then(
      (component) => {
        loaded = component;
      },
      () => {
        pending = null;
      },
    );
    return pending;
  };

  function LazySheet(props: P) {
    const [, rerender] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
      if (loaded !== null) return undefined;
      let live = true;
      void warm().then(() => {
        if (live) rerender();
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

/** Loads every sheet chunk. Resolves when all are loaded or failed (a failure is retried on the next open). */
export function warmLibrarySheets(): Promise<unknown> {
  return Promise.all([newNotebook.warm(), name.warm(), move.warm(), tags.warm(), smartView.warm()]);
}

/** Warms the sheets when the browser is idle; returns a cancel function. */
export function warmLibrarySheetsWhenIdle(): () => void {
  if (typeof globalThis.requestIdleCallback === 'function') {
    const id = globalThis.requestIdleCallback(
      () => {
        void warmLibrarySheets();
      },
      { timeout: 4000 },
    );
    return () => {
      globalThis.cancelIdleCallback(id);
    };
  }
  const id = setTimeout(() => {
    void warmLibrarySheets();
  }, 1500);
  return () => {
    clearTimeout(id);
  };
}
