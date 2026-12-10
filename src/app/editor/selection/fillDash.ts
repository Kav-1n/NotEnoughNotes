/**
 * Fill and line style for the selection (C6 item 11): extension `c6.fillDash` registers `selection.fill` (a toggle,
 * checked when every fillable selected shape is filled) and `selection.lineStyle:solid`, `:dashed`, `:dotted` (checked
 * when the selection's dashable strokes all draw that style). Group `edit`, no shortcuts; each is enabled on a writable
 * page while its selection member is not null. Each run is one Undo step (`fillSelection`, `lineStyleSelection`).
 */
import type { LineStyle } from '@/ink';
import type { Action } from '@/engine/actions/types';
import { fillSelection, lineStyleSelection } from '@/engine/selection/ops';
import { controllerFor } from '@/engine/selection/state';
import type { EngineExtension, EngineExtensionFactory } from '@/engine/types';
import { t } from '@/ui/strings';

export const FILL_DASH_EXTENSION_ID = 'c6.fillDash';
export const FILL_ACTION_ID = 'selection.fill';
export const LINE_STYLES: readonly LineStyle[] = ['solid', 'dashed', 'dotted'];

/** `selection.lineStyle:<style>`. */
export function lineStyleActionId(lineStyle: LineStyle): string {
  return `selection.lineStyle:${lineStyle}`;
}

/** The selection row label of each line style (`selection.lineSolid`, `.lineDashed`, `.lineDotted`). */
export function lineStyleActionTitle(lineStyle: LineStyle): string {
  if (lineStyle === 'dashed') return t('selection.lineDashed');
  if (lineStyle === 'dotted') return t('selection.lineDotted');
  return t('selection.lineSolid');
}

export const createFillDashExtension: EngineExtensionFactory = (ctx): EngineExtension => {
  const ctrl = controllerFor(ctx.selection);
  const env = ctrl?.env() ?? null;
  if (ctrl === undefined || env === null) {
    return { destroy: () => undefined };
  }
  const writable = (): boolean =>
    !ctrl.api.get().empty && !env.status.readOnly() && !ctx.history.busy;
  const fill = (): 'none' | 'some' | 'all' | null => ctrl.api.get().fill ?? null;
  const lineStyle = (): LineStyle | 'mixed' | null => ctrl.api.get().lineStyle ?? null;

  const fillAction: Action<{ readonly on?: boolean } | undefined> = {
    id: FILL_ACTION_ID,
    group: 'edit',
    title: t('selection.fill'),
    icon: 'paint-bucket',
    enabled: () => writable() && fill() !== null,
    checked: () => fill() === 'all',
    run: (_c, args) => {
      const on = args?.on ?? fill() !== 'all';
      fillSelection(env, ctrl, on, t('selection.fill'));
    },
  };
  const styleActions = LINE_STYLES.map((style): Action => ({
    id: lineStyleActionId(style),
    group: 'edit',
    title: lineStyleActionTitle(style),
    icon: 'square-dashed',
    enabled: () => writable() && lineStyle() !== null,
    checked: () => lineStyle() === style,
    run: () => {
      lineStyleSelection(env, ctrl, style, lineStyleActionTitle(style));
    },
  }));
  // `b3s.selection` already calls `actions.changed()` on every selection snapshot, which carries `fill` and `lineStyle`.
  const offs = [
    ctx.actions.register(fillAction),
    ...styleActions.map((a) => ctx.actions.register(a)),
  ];
  return {
    destroy() {
      for (const off of offs) off();
    },
  };
};
