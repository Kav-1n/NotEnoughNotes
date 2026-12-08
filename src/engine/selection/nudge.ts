/**
 * Keyboard nudge coalescing (B3s-fix ruling 9): the first keydown of a chord opens one history group and the key
 * repeats run inside it, so a held arrow key is one undo step. The group ends on that key's keyup, on another chord,
 * on blur or visibilitychange, on a selection change, or after `NUDGE_GROUP_IDLE_MS` without a repeat.
 */
import { scheduleClockTimer } from '@/lib/clock';
import type { Matrix } from '@/lib/pure/geometry';
import type { HistoryGroup } from '@/model';
import type { HistoryMeta } from '../types';
import { NUDGE_GROUP_IDLE_MS } from './constants';
import { bakeSelectionInto } from './ops';
import type { SelectionController } from './state';
import type { SelectionEnv } from './index';

export interface Nudger {
  /** True while a nudge group is open (the nudge actions stay enabled although history is busy). */
  isOpen(): boolean;
  /** Keyboard nudges run inside the chord's group; any other source is one run per call. Returns whether it wrote. */
  nudge(chord: string, key: string, m: Matrix, label: string, keyboard: boolean): boolean;
  destroy(): void;
}

interface Open {
  readonly group: HistoryGroup<HistoryMeta>;
  readonly chord: string;
  readonly key: string;
  readonly pageId: string;
  readonly ids: string;
}

const idsOf = (sel: { strokeIds: readonly string[]; itemIds: readonly string[] }): string =>
  `${sel.strokeIds.join(',')}|${sel.itemIds.join(',')}`;

export function createNudger(
  env: SelectionEnv,
  ctrl: SelectionController,
  doc: Document,
  fallback: (m: Matrix, label: string) => boolean,
): Nudger {
  let open: Open | null = null;
  let cancelIdle: (() => void) | null = null;
  const win = doc.defaultView;

  const end = (): void => {
    const g = open;
    if (g === null) {
      return;
    }
    open = null;
    cancelIdle?.();
    cancelIdle = null;
    win?.removeEventListener('keyup', onKeyUp, true);
    win?.removeEventListener('blur', end);
    doc.removeEventListener('visibilitychange', end);
    offSel();
    g.group.end({
      pageId: g.pageId,
      camera: env.camera.state(),
      selection: ctrl.api.toMeta(),
    });
    ctrl.refresh();
  };
  function onKeyUp(e: KeyboardEvent): void {
    if (open !== null && e.key === open.key) {
      end();
    }
  }
  let offSel: () => void = () => undefined;
  const armIdle = (): void => {
    cancelIdle?.();
    cancelIdle = scheduleClockTimer(env.clock, NUDGE_GROUP_IDLE_MS, end);
  };

  return {
    isOpen: () => open !== null,
    nudge(chord, key, m, label, keyboard) {
      if (!keyboard) {
        end();
        return fallback(m, label);
      }
      const sel = ctrl.api.get();
      if (sel.empty || sel.pageId === null) {
        return false;
      }
      if (open !== null && (open.chord !== chord || open.ids !== idsOf(sel))) {
        end();
      }
      if (open === null) {
        if (env.history.busy || env.status.readOnly()) {
          return false;
        }
        open = {
          group: env.history.group(label),
          chord,
          key,
          pageId: sel.pageId,
          ids: idsOf(sel),
        };
        win?.addEventListener('keyup', onKeyUp, true);
        win?.addEventListener('blur', end);
        doc.addEventListener('visibilitychange', end);
        offSel = ctrl.api.subscribe(() => {
          const now = ctrl.api.get();
          if (open !== null && (now.pageId !== open.pageId || idsOf(now) !== open.ids)) {
            end();
          }
        });
      }
      const page = env.pages.page(open.pageId);
      if (page === null) {
        end();
        return false;
      }
      open.group.run(() => {
        bakeSelectionInto(env, page, sel, m);
      });
      ctrl.refresh();
      armIdle();
      return true;
    },
    destroy: end,
  };
}
