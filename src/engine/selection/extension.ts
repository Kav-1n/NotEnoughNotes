/**
 * The selection's engine actions (B3s item 16), registered through an engine extension because only the extension
 * context carries `tools.select` and `announce`. Positional actions read `ctx.point` (client coordinates).
 */
import type { Action } from '../actions/types';
import type { EngineExtension, EngineExtensionFactory } from '../types';
import { NUDGE_FAR_PT, NUDGE_PT, SIZE_STEP_PCT } from './constants';
import {
  applyMatrixToSelection,
  deleteSelection,
  recolorSelection,
  reweightSelection,
  selectAll,
} from './ops';
import { clipboardActions, installClipboardListeners } from './clipboardActions';
import { selectionStrings } from './strings';
import { controllerFor, type LassoFilters } from './state';
import { selectAtPoint } from './tap';

type Dir = 'left' | 'right' | 'up' | 'down';
const DIRS: readonly { dir: Dir; key: string; dx: number; dy: number }[] = [
  { dir: 'left', key: 'ArrowLeft', dx: -1, dy: 0 },
  { dir: 'right', key: 'ArrowRight', dx: 1, dy: 0 },
  { dir: 'up', key: 'ArrowUp', dx: 0, dy: -1 },
  { dir: 'down', key: 'ArrowDown', dx: 0, dy: 1 },
];

export const selectionExtension: EngineExtensionFactory = (ctx): EngineExtension => {
  const ctrl = controllerFor(ctx.selection);
  const env = ctrl?.env() ?? null;
  if (ctrl === undefined || env === null) {
    return { destroy: () => undefined };
  }
  ctrl.setAnnouncer((message) => {
    ctx.announce(message);
  });
  const s = selectionStrings(ctx.strings);
  if (ctx.device.lassoFilters !== undefined) {
    ctrl.setFilters(ctx.device.lassoFilters);
  }
  const writable = (): boolean => !env.status.readOnly() && !ctx.history.busy;
  const has = (): boolean => !ctrl.api.get().empty;
  const canWrite = (): boolean => has() && writable();
  const list: Action<never>[] = [];
  const add = <A>(action: Action<A>): void => {
    list.push(action);
  };
  const centre = (): { x: number; y: number } => {
    const b = ctrl.api.get().bounds;
    return b === null ? { x: 0, y: 0 } : { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  };
  const about = (m: readonly [number, number, number, number], c: { x: number; y: number }) =>
    [m[0], m[1], m[2], m[3], c.x - m[0] * c.x - m[2] * c.y, c.y - m[1] * c.x - m[3] * c.y] as const;

  add({
    id: 'tool.select:lasso',
    group: 'tools',
    title: s.lassoLabel,
    get icon() {
      return ctrl.api.get().filtersActive ? 'lasso-select' : 'lasso';
    },
    shortcuts: [{ key: 'l' }],
    enabled: () => true,
    checked: () => ctrl.lassoActive(),
    run: () => {
      ctx.tools.select('lasso');
    },
  });
  add<LassoFilters>({
    id: 'selection.setLassoFilters',
    group: 'tools',
    title: s.lassoLabel,
    enabled: () => true,
    run: (_c, filters) => {
      ctrl.setFilters(filters);
      ctx.device.setLassoFilters?.(filters);
    },
  });
  add({
    id: 'edit.delete',
    group: 'edit',
    title: s.deleteLabel,
    icon: 'trash',
    shortcuts: [{ key: 'Backspace' }, { key: 'Delete' }],
    enabled: canWrite,
    run: () => {
      deleteSelection(env, ctrl, s.deleteLabel);
    },
  });
  add({
    id: 'edit.selectAll',
    group: 'edit',
    title: s.selectAllLabel,
    shortcuts: [{ key: 'a', mod: true }],
    enabled: () => ctx.pages.currentId() !== null,
    run: () => {
      const id = ctx.pages.currentId();
      if (id !== null) {
        selectAll(env, ctrl, id);
      }
    },
  });
  add({
    id: 'selection.selectAt',
    group: 'edit',
    title: s.selectAllLabel,
    enabled: () => true,
    run: (actionCtx) => {
      const client = actionCtx.point ?? viewportCentre(ctx.overlay.element);
      const at = ctx.pages.pageAt(client);
      if (at !== null) {
        selectAtPoint(env, ctrl, at, 'mouse', actionCtx);
      }
    },
  });
  add({
    id: 'selection.cancel',
    group: 'edit',
    title: s.cancelLabel,
    enabled: () => {
      const ph = ctrl.phase();
      return ph === 'lasso' || ph === 'transform' || ph === 'shape' || ph === 'moveHere';
    },
    run: () => {
      if (!ctrl.cancelActive()) {
        ctrl.setPhase('idle');
      }
    },
  });
  add({
    id: 'selection.clear',
    group: 'edit',
    title: s.clearLabel,
    enabled: has,
    run: () => {
      ctrl.api.clear();
      ctrl.announce(s.selectionCleared);
      ctx.overlay.element.ownerDocument.querySelector<HTMLElement>('[data-nen-canvas]')?.focus();
    },
  });
  for (const d of DIRS) {
    for (const far of [false, true]) {
      const step = far ? NUDGE_FAR_PT : NUDGE_PT;
      add({
        id: `${far ? 'selection.nudgeFar' : 'selection.nudge'}:${d.dir}`,
        group: 'edit',
        title: s.nudgeLabel,
        shortcuts: [{ key: d.key, shift: far }],
        enabled: canWrite,
        run: () => {
          applyMatrixToSelection(env, ctrl, [1, 0, 0, 1, d.dx * step, d.dy * step], s.nudgeLabel);
        },
      });
    }
  }
  add<{ color: string }>({
    id: 'selection.recolor',
    group: 'edit',
    title: s.recolorLabel,
    icon: 'palette',
    enabled: () => canWrite() && ctrl.api.get().hasInk,
    run: (_c, args) => {
      recolorSelection(env, ctrl, args.color, s.recolorLabel);
    },
  });
  add<{ width: number }>({
    id: 'selection.reweight',
    group: 'edit',
    title: s.reweightLabel,
    enabled: () => canWrite() && ctrl.api.get().hasInk,
    run: (_c, args) => {
      reweightSelection(env, ctrl, args.width, s.reweightLabel);
    },
  });
  add<{ dir: 'left' | 'right' }>({
    id: 'selection.rotate90',
    group: 'edit',
    title: s.rotateRightLabel,
    icon: 'rotate-cw',
    enabled: canWrite,
    run: (_c, args) => {
      const sign = args.dir === 'left' ? -1 : 1;
      applyMatrixToSelection(env, ctrl, about([0, sign, -sign, 0], centre()), s.sizeLabel);
    },
  });
  add<{ percent: number }>({
    id: 'selection.scale',
    group: 'edit',
    title: s.sizeLabel,
    enabled: canWrite,
    run: (_c, args) => {
      const k = Math.max(SIZE_STEP_PCT, args.percent) / 100;
      applyMatrixToSelection(env, ctrl, about([k, 0, 0, k], centre()), s.sizeLabel);
    },
  });
  list.push(...clipboardActions({ ctx, env, ctrl, s }));
  const offClip = installClipboardListeners({ ctx, env, ctrl, s });
  const offs = list.map((a) => ctx.actions.register(a));
  const offSel = ctrl.api.subscribe(() => {
    ctx.actions.changed();
  });
  return {
    destroy() {
      offSel();
      offClip();
      for (const off of offs) {
        off();
      }
    },
  };
};

function viewportCentre(el: HTMLElement): { x: number; y: number } {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}
