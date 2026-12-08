/**
 * Zoom Box engine extension (INK-8; B3x items 10–15).
 *
 * Registers engine-side actions:
 * - `zoomBox.toggle` (group `'view'`, icon `'zoom-window'`, checked when open)
 * - `zoomBox.newLine` (group `'view'`, shortcut `Enter` / Return, `inEditable: false`, enabled when open)
 * - `zoomBox.back` (group `'view'`, enabled when open)
 * - `zoomBox.advance` (group `'view'`, enabled when open)
 *
 * Never declares Escape or Space (B12's Escape chain and Space-pan are unchanged).
 */
import type { Action } from '../actions/types';
import type { EngineExtension, EngineExtensionFactory, Unsubscribe } from '../types';
import { createZoomBoxController } from './controller';

export const createZoomBoxExtension: EngineExtensionFactory = (ctx): EngineExtension => {
  let destroyed = false;
  const ctrl = createZoomBoxController(ctx);
  const isWritable = (): boolean => !destroyed && !ctx.engine.getSnapshot('status').readOnly;
  const isBoxOpen = (): boolean => isWritable() && ctrl.snapshot().open;

  const s = ctx.strings;
  const cleanups: Unsubscribe[] = [];
  const register = <A = void>(action: Action<A>): void => {
    cleanups.push(ctx.actions.register(action));
  };

  register({
    id: 'zoomBox.toggle',
    group: 'view',
    title: s.zoomBox ?? 'Zoom box',
    icon: 'zoom-window',
    enabled: isWritable,
    checked: () => ctrl.snapshot().open,
    run: () => {
      if (!isWritable()) return;
      ctrl.toggle();
    },
  });

  register({
    id: 'zoomBox.newLine',
    group: 'view',
    title: s.zoomBoxNewLine ?? 'New line',
    shortcuts: [{ key: 'Enter' }],
    inEditable: false,
    enabled: isBoxOpen,
    run: () => {
      if (!isBoxOpen()) return;
      ctrl.newLine();
    },
  });

  register({
    id: 'zoomBox.back',
    group: 'view',
    title: s.zoomBoxBack ?? 'Move frame left',
    enabled: isBoxOpen,
    run: () => {
      if (!isBoxOpen()) return;
      ctrl.back();
    },
  });

  register({
    id: 'zoomBox.advance',
    group: 'view',
    title: s.zoomBoxAdvance ?? 'Move frame right',
    enabled: isBoxOpen,
    run: () => {
      if (!isBoxOpen()) return;
      ctrl.advance();
    },
  });

  cleanups.push(
    ctx.engine.subscribe('status', () => {
      ctx.actions.changed();
    }),
  );

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const off of cleanups.reverse()) off();
      ctrl.destroy();
    },
  };
};
