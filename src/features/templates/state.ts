import type { Engine } from '@/engine';
import type { Unsubscribe } from '@/lib/pure/geometry';

export type NavigatorTab = 'pages' | 'outlines' | 'bookmarks';

export interface ReturnTarget {
  readonly pageId: string;
  readonly pageNumber: number;
  readonly targetPageId?: string | undefined;
}

export interface TemplatesSnapshot {
  readonly navigatorOpen: boolean;
  readonly tab: NavigatorTab;
  readonly gridOpen: boolean;
  readonly returnTarget: ReturnTarget | null;
  readonly paperSheetOpen: boolean;
  readonly paperSheetPageId: string | null;
  readonly marginShrinkConfirmPageId: string | null;
}

export interface TemplatesStateHandle {
  subscribe(cb: () => void): Unsubscribe;
  getSnapshot(): TemplatesSnapshot;
}

export interface TemplatesController extends TemplatesStateHandle {
  setNavigatorOpen(
    open: boolean,
    options?: { readonly tab?: NavigatorTab; readonly gridOpen?: boolean },
  ): void;
  setTab(tab: NavigatorTab): void;
  setGridOpen(open: boolean): void;
  setReturnTarget(target: ReturnTarget | null): void;
  openPaperSheet(pageId: string | null): void;
  closePaperSheet(): void;
  openMarginShrinkConfirm(pageId: string): void;
  closeMarginShrinkConfirm(): void;
  destroy(): void;
}

const controllers = new WeakMap<Engine, TemplatesController>();

export function createTemplatesController(options: {
  readonly initialTab: NavigatorTab;
  readonly onChange: () => void;
  readonly onTabPersist?: (tab: NavigatorTab) => void;
}): TemplatesController {
  let snapshot: TemplatesSnapshot = {
    navigatorOpen: false,
    tab: options.initialTab,
    gridOpen: false,
    returnTarget: null,
    paperSheetOpen: false,
    paperSheetPageId: null,
    marginShrinkConfirmPageId: null,
  };

  const listeners = new Set<() => void>();

  const update = (next: TemplatesSnapshot): void => {
    if (
      next.navigatorOpen === snapshot.navigatorOpen &&
      next.tab === snapshot.tab &&
      next.gridOpen === snapshot.gridOpen &&
      next.returnTarget === snapshot.returnTarget &&
      next.paperSheetOpen === snapshot.paperSheetOpen &&
      next.paperSheetPageId === snapshot.paperSheetPageId &&
      next.marginShrinkConfirmPageId === snapshot.marginShrinkConfirmPageId
    ) {
      return;
    }
    snapshot = next;
    options.onChange();
    for (const listener of [...listeners]) {
      listener();
    }
  };

  return {
    subscribe(cb: () => void): Unsubscribe {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },

    getSnapshot(): TemplatesSnapshot {
      return snapshot;
    },

    setNavigatorOpen(open, opts): void {
      const nextTab = opts?.tab ?? snapshot.tab;
      if (nextTab !== snapshot.tab) {
        options.onTabPersist?.(nextTab);
      }
      update({
        ...snapshot,
        navigatorOpen: open,
        tab: nextTab,
        gridOpen: open
          ? (opts?.gridOpen ?? (snapshot.navigatorOpen ? snapshot.gridOpen : false))
          : false,
      });
    },

    setTab(tab): void {
      if (tab !== snapshot.tab) {
        options.onTabPersist?.(tab);
      }
      update({ ...snapshot, tab });
    },

    setGridOpen(open): void {
      update({ ...snapshot, gridOpen: open, navigatorOpen: open ? true : snapshot.navigatorOpen });
    },

    setReturnTarget(target): void {
      update({ ...snapshot, returnTarget: target });
    },

    openPaperSheet(pageId): void {
      update({ ...snapshot, paperSheetOpen: true, paperSheetPageId: pageId });
    },

    closePaperSheet(): void {
      update({ ...snapshot, paperSheetOpen: false, paperSheetPageId: null });
    },

    openMarginShrinkConfirm(pageId): void {
      update({ ...snapshot, marginShrinkConfirmPageId: pageId });
    },

    closeMarginShrinkConfirm(): void {
      update({ ...snapshot, marginShrinkConfirmPageId: null });
    },

    destroy(): void {
      listeners.clear();
    },
  };
}

export function attachTemplatesController(engine: Engine, controller: TemplatesController): void {
  controllers.set(engine, controller);
}

export function detachTemplatesController(engine: Engine): void {
  controllers.delete(engine);
}

export function templatesControllerOf(engine: Engine): TemplatesController | null {
  return controllers.get(engine) ?? null;
}

/**
 * Public read-only subscription handle for the templates extension state on `engine` (N1).
 * Returns `null` before the extension factory runs or after `destroy()`.
 */
export function templatesStateOf(engine: Engine): TemplatesStateHandle | null {
  const ctrl = controllers.get(engine);
  if (!ctrl) return null;
  return {
    subscribe: (cb) => ctrl.subscribe(cb),
    getSnapshot: () => ctrl.getSnapshot(),
  };
}
