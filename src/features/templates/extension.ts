import type {
  Engine,
  EngineExtension,
  EngineExtensionContext,
  EngineExtensionFactory,
  PageRecord,
} from '@/engine';
import type { Unsubscribe } from '@/lib/pure/geometry';
import type { PageAccessor } from '@/model';
import type { DocStore } from '@/storage';
import type { TemplatesErrorKey } from './editorRuntime';
import { registerPageActions } from './actions';
import { dismissActiveDefaultToast } from './operations';
import { getActiveThumbnailService } from './runtime';
import {
  attachTemplatesController,
  createTemplatesController,
  detachTemplatesController,
  type NavigatorTab,
  type ReturnTarget,
} from './state';

export interface TemplatesExtensionDevice {
  get(key: 'pages.navigatorTab'): NavigatorTab;
  set(key: 'pages.navigatorTab', value: NavigatorTab): Promise<void>;
}

export interface TemplatesExtensionDeps {
  readonly docStore: DocStore;
  readonly device: TemplatesExtensionDevice;
  readonly onNotifyError?: (key: TemplatesErrorKey) => void;
}

const extensionContexts = new WeakMap<Engine, EngineExtensionContext>();

export function extensionContextOf(engine: Engine): EngineExtensionContext | null {
  return extensionContexts.get(engine) ?? null;
}

function pageFingerprint(page: PageRecord): string {
  return `${page.paper}|${String(page.size.w)}x${String(page.size.h)}|${JSON.stringify(page.template)}|${JSON.stringify(page.pdf ?? null)}`;
}

export function createTemplatesExtensionFactory(
  deps: TemplatesExtensionDeps,
): EngineExtensionFactory {
  return (ctx: EngineExtensionContext): EngineExtension => {
    const controller = createTemplatesController({
      initialTab: deps.device.get('pages.navigatorTab'),
      onChange: () => {
        ctx.actions.changed();
      },
      onTabPersist: (tab) => {
        void deps.device.set('pages.navigatorTab', tab).catch(() => {
          // Device settings failures are surfaced by DeviceSettingsStore's own problem handler.
        });
      },
    });

    attachTemplatesController(ctx.engine, controller);
    extensionContexts.set(ctx.engine, ctx);

    const unsubActions = registerPageActions(ctx, controller, {
      docStore: deps.docStore,
      ...(deps.onNotifyError ? { onNotifyError: deps.onNotifyError } : {}),
    });

    // Track returnTarget lifecycle (Ruling 5): once the jump target is reached, any subsequent
    // current-page change (via engine's 'page' event, including hand scroll) clears the Back pill.
    const currentEnginePageId = (): string | null =>
      ctx.engine.getSnapshot('page').pageId ?? ctx.pages.currentId();
    let trackedReturnTarget: ReturnTarget | null = controller.getSnapshot().returnTarget;
    let returnTargetReached = false;
    const unsubController = controller.subscribe(() => {
      const next = controller.getSnapshot().returnTarget;
      if (next !== trackedReturnTarget) {
        trackedReturnTarget = next;
        returnTargetReached =
          next?.targetPageId !== undefined && currentEnginePageId() === next.targetPageId;
      }
    });

    // Freshness wiring (Ruling 3 / Issue 5): subscribe to notebook page changes and to open
    // page-doc updates, calling `invalidatePage` (>= 1000 ms debounced, lane-scheduled).
    const pageFingerprints = new Map<string, string>();
    const observedPageAccessors = new Map<
      string,
      { readonly accessor: PageAccessor; readonly unsub: Unsubscribe }
    >();

    const syncFreshness = (isInitial: boolean): void => {
      const list = ctx.pages.list();
      const liveIds = new Set<string>();
      const thumbs = getActiveThumbnailService();

      for (const page of list) {
        liveIds.add(page.id);
        const fp = pageFingerprint(page);
        const prev = pageFingerprints.get(page.id);
        if (!isInitial && prev !== undefined && prev !== fp) {
          thumbs?.invalidatePage(page);
        }
        pageFingerprints.set(page.id, fp);

        const accessor = ctx.pages.page(page.id);
        const existing = observedPageAccessors.get(page.id);
        if (accessor && existing?.accessor !== accessor) {
          existing?.unsub();
          const pageId = page.id;
          const unsub = accessor.observe(() => {
            const rec = ctx.pages.record(pageId);
            if (rec) {
              getActiveThumbnailService()?.invalidatePage(rec);
            }
          });
          observedPageAccessors.set(page.id, { accessor, unsub });
        } else if (!accessor && existing) {
          existing.unsub();
          observedPageAccessors.delete(page.id);
        }
      }

      for (const id of [...pageFingerprints.keys()]) {
        if (!liveIds.has(id)) {
          pageFingerprints.delete(id);
        }
      }
      for (const [id, entry] of [...observedPageAccessors.entries()]) {
        if (!liveIds.has(id)) {
          entry.unsub();
          observedPageAccessors.delete(id);
        }
      }
    };

    syncFreshness(true);

    let lastPageId = currentEnginePageId();
    const unsubPageEvent = ctx.engine.subscribe('page', () => {
      const nextPageId = currentEnginePageId();
      if (nextPageId !== lastPageId) {
        lastPageId = nextPageId;
        const rt = controller.getSnapshot().returnTarget;
        if (rt) {
          if (rt.targetPageId && nextPageId === rt.targetPageId) {
            returnTargetReached = true;
          } else if (returnTargetReached || nextPageId === rt.pageId || !rt.targetPageId) {
            returnTargetReached = false;
            controller.setReturnTarget(null);
          }
        }
      }
    });
    const unsubPages = ctx.pages.subscribe(() => {
      syncFreshness(false);
      ctx.actions.changed();
    });
    const unsubStatus = ctx.engine.subscribe('status', () => {
      ctx.actions.changed();
    });

    return {
      destroy(): void {
        dismissActiveDefaultToast(ctx);
        for (const entry of observedPageAccessors.values()) {
          entry.unsub();
        }
        observedPageAccessors.clear();
        pageFingerprints.clear();
        unsubController();
        unsubStatus();
        unsubPageEvent();
        unsubPages();
        unsubActions();
        controller.destroy();
        detachTemplatesController(ctx.engine);
        extensionContexts.delete(ctx.engine);
      },
    };
  };
}
