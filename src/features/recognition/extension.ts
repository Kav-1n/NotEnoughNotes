/**
 * The `'b10.convert'` engine extension (B10 item 12): one Convert controller per engine and the
 * `selection.convertToText` action, which B3s's selection bar shows once it is registered.
 */
import type { Action } from '@/engine/actions/types';
import type { EngineExtension, EngineExtensionContext } from '@/engine/types';
import { t } from '@/ui/strings';
import { bindConvert, createConvertController, type ConvertDeps } from './convert';

export function createConvertExtension(deps: ConvertDeps) {
  return (ctx: EngineExtensionContext): EngineExtension => {
    const controller = createConvertController(
      {
        selection: ctx.selection,
        hit: ctx.hit,
        pages: ctx.pages,
        camera: ctx.camera,
        prefs: ctx.prefs,
        readOnly: () => ctx.engine.getSnapshot('status').readOnly,
        subscribeStatus: (listener) => ctx.engine.subscribe('status', listener),
        announce: (message) => {
          ctx.announce(message);
        },
      },
      deps,
      () => {
        ctx.actions.changed();
      },
    );
    const unbind = bindConvert(ctx.engine, controller);
    const convert: Action = {
      id: 'selection.convertToText',
      title: t('selection.convertToText'),
      icon: 'sparkles',
      group: 'edit',
      enabled: () => controller.canStart(),
      run: () => {
        controller.start();
      },
    };
    const offAction = ctx.actions.register(convert);
    return {
      destroy(): void {
        offAction();
        unbind();
        controller.destroy();
      },
    };
  };
}
