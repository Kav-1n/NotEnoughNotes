import type {
  Engine,
  EngineExtension,
  EngineExtensionContext,
  EngineExtensionFactory,
} from '@/engine';
import type { DocStore } from '@/storage';
import type { StringKeyWithoutParams } from '@/ui/strings';
import { registerPageActions } from './actions';
import {
  attachTemplatesController,
  createTemplatesController,
  detachTemplatesController,
  type NavigatorTab,
} from './state';

export interface TemplatesExtensionDevice {
  get(key: 'pages.navigatorTab'): NavigatorTab;
  set(key: 'pages.navigatorTab', value: NavigatorTab): Promise<void>;
}

export interface TemplatesExtensionDeps {
  readonly docStore: DocStore;
  readonly device: TemplatesExtensionDevice;
  readonly onNotifyError?: (key: StringKeyWithoutParams) => void;
}

const extensionContexts = new WeakMap<Engine, EngineExtensionContext>();

export function extensionContextOf(engine: Engine): EngineExtensionContext | null {
  return extensionContexts.get(engine) ?? null;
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

    // Keep action enabled/checked states synced when pages or status change, and clear returnTarget
    // when the user navigates to a different page manually.
    let lastPageId = ctx.pages.currentId();
    const unsubPages = ctx.pages.subscribe(() => {
      const nextPageId = ctx.pages.currentId();
      if (nextPageId !== lastPageId) {
        lastPageId = nextPageId;
      }
      ctx.actions.changed();
    });
    const unsubStatus = ctx.engine.subscribe('status', () => {
      ctx.actions.changed();
    });

    return {
      destroy(): void {
        unsubStatus();
        unsubPages();
        unsubActions();
        controller.destroy();
        detachTemplatesController(ctx.engine);
        extensionContexts.delete(ctx.engine);
      },
    };
  };
}
