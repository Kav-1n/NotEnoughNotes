/**
 * Arrowhead toggles (C3 item 9): the `c3.arrows` engine extension registers `selection.arrowStart`
 * and `selection.arrowEnd` once the lazy arrow kit is in (at once when it already is), so until then
 * the editor is exactly as before C3: no toggles and no Arrowheads row. Each is enabled while the
 * selection is one pen line, polyline or arrow on a writable page, checked while that end has a
 * head, and turns the head on or off in one Undo step through `setArrowhead`. No shortcuts.
 */
import type { Action } from '@/engine/actions/types';
import { selectedArrowheads, setArrowhead } from '@/engine/selection/ops';
import { controllerFor } from '@/engine/selection/state';
import type { EngineExtension, EngineExtensionFactory } from '@/engine/types';
import { arrowKit, loadArrowKit } from '@/ink';
import { t } from '@/ui/strings';

export const ARROWS_EXTENSION_ID = 'c3.arrows';
export const ARROW_START_ACTION = 'selection.arrowStart';
export const ARROW_END_ACTION = 'selection.arrowEnd';

export const createArrowsExtension: EngineExtensionFactory = (ctx): EngineExtension => {
  const ctrl = controllerFor(ctx.selection);
  const env = ctrl?.env() ?? null;
  if (ctrl === undefined || env === null) {
    return { destroy: () => undefined };
  }
  const heads = (): ReturnType<typeof selectedArrowheads> => selectedArrowheads(env, ctrl);
  const writable = (): boolean => !env.status.readOnly() && !ctx.history.busy;
  const toggle = (id: string, end: 'start' | 'end', label: string): Action =>
    Object.freeze({
      id,
      group: 'edit',
      title: label,
      enabled: () => writable() && heads() !== null,
      checked: () => heads()?.[end] === true,
      run: () => {
        const now = heads();
        if (now !== null && writable()) {
          setArrowhead(env, ctrl, end, !now[end], label);
        }
      },
    });
  const offs: (() => void)[] = [];
  let live = true;
  const install = (): void => {
    if (!live) {
      return;
    }
    offs.push(
      ctx.actions.register(toggle(ARROW_START_ACTION, 'start', t('selection.arrowStart'))),
      ctx.actions.register(toggle(ARROW_END_ACTION, 'end', t('selection.arrowEnd'))),
      ctrl.api.subscribe(() => {
        ctx.actions.changed();
      }),
    );
  };
  if (arrowKit() === null) {
    // A failed import leaves the toggles off; the next editor (and its extension) tries again.
    void loadArrowKit().then((kit) => {
      if (kit !== null) {
        install();
      }
    });
  } else {
    install();
  }
  return {
    destroy() {
      live = false;
      for (const off of offs.splice(0)) {
        off();
      }
    },
  };
};
