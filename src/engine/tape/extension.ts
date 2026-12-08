/**
 * Study Tape & Pencil engine extension (B3x items 1, 3, 4, 5, 8, 14, 15).
 *
 * Registers engine-side actions:
 * - `tool.select:pencil`
 * - `tool.select:tape`
 * - `tape.toggleAt` (positional, reads `ctx.point` in client coordinates)
 * - `tape.revealAll` / `tape.hideAll`
 */
import { canRender, TOOL } from '@/ink';
import type { Action, ActionContext } from '../actions/types';
import { PENCIL_ID } from '../tools/pen';
import type { Engine, EngineExtension, EngineExtensionFactory, Unsubscribe } from '../types';
import { pageHasTapeInState, setAllTapeRevealed, toggleTapeOnPage } from './toggle';
import { TAPE_ID, TAPE_TAP_TOLERANCE_PT } from './tool';

const tapeAnnouncers = new WeakMap<Engine, (message: string) => void>();

/** Returns the polite announcer registered by `createTapeExtension` for `engine` (ruling 14). */
export function tapeAnnouncerFor(engine: Engine): ((message: string) => void) | undefined {
  return tapeAnnouncers.get(engine);
}

export const createTapeExtension: EngineExtensionFactory = (ctx): EngineExtension => {
  const announce = (message: string): void => {
    ctx.announce(message);
  };
  tapeAnnouncers.set(ctx.engine, announce);
  let destroyed = false;
  let observedPageId: string | null = null;
  let unsubObservedPage: Unsubscribe | null = null;

  const isWritable = (): boolean => !destroyed && !ctx.engine.getSnapshot('status').readOnly;

  function syncPageObserver(): void {
    const pageId = ctx.pages.currentId();
    if (pageId === observedPageId) return;
    unsubObservedPage?.();
    unsubObservedPage = null;
    observedPageId = pageId;
    const page = pageId === null ? null : ctx.pages.page(pageId);
    if (page !== null) {
      unsubObservedPage = page.observe(() => {
        ctx.actions.changed();
      });
    }
  }

  function findTapeAt(
    actionCtx: ActionContext,
  ): { readonly pageId: string; readonly strokeId: string } | null {
    const point = actionCtx.point;
    if (point === undefined) return null;
    const hit = ctx.pages.pageAt(point);
    if (hit === null) return null;
    for (const id of ctx.hit.strokesAt(hit.pageId, hit.at, TAPE_TAP_TOLERANCE_PT)) {
      const stroke = ctx.hit.stroke(hit.pageId, id);
      if (stroke !== null && canRender(stroke) && stroke.tool === TOOL.tape) {
        return { pageId: hit.pageId, strokeId: id };
      }
    }
    return null;
  }

  function currentPageHasTape(revealed: boolean): boolean {
    const pageId = ctx.pages.currentId();
    if (pageId === null) return false;
    const page = ctx.pages.page(pageId);
    if (page === null) return false;
    return pageHasTapeInState(page, revealed);
  }

  const s = ctx.strings;
  const cleanups: Unsubscribe[] = [];
  const register = <A = void>(action: Action<A>): void => {
    cleanups.push(ctx.actions.register(action));
  };

  register({
    id: 'tool.select:pencil',
    group: 'tools',
    title: s.pencil ?? 'Pencil',
    icon: 'pencil-line',
    enabled: isWritable,
    checked: () => ctx.tools.activeId() === PENCIL_ID,
    run: () => {
      if (!isWritable()) return;
      ctx.tools.select(PENCIL_ID);
    },
  });

  register({
    id: 'tool.select:tape',
    group: 'tools',
    title: s.tape ?? 'Study Tape',
    icon: 'study-tape',
    enabled: isWritable,
    checked: () => ctx.tools.activeId() === TAPE_ID,
    run: () => {
      if (!isWritable()) return;
      ctx.tools.select(TAPE_ID);
    },
  });

  register({
    id: 'tape.toggleAt',
    group: 'tools',
    title: s.tapeToggle ?? 'Reveal or hide tape',
    enabled: (actionCtx) => isWritable() && findTapeAt(actionCtx) !== null,
    run: (actionCtx) => {
      if (!isWritable()) return;
      const target = findTapeAt(actionCtx);
      if (target === null) return;
      const res = ctx.pages.edit(target.pageId, s.tapeToggle ?? 'Reveal or hide tape', (page) =>
        toggleTapeOnPage(page, target.strokeId),
      );
      if (res?.value.toggled) {
        ctx.announce(
          res.value.revealed
            ? (s.tapeRevealed ?? 'Tape revealed')
            : (s.tapeHidden ?? 'Tape hidden'),
        );
      }
    },
  });

  register({
    id: 'tape.revealAll',
    group: 'pages',
    title: s.tapeRevealAll ?? 'Reveal all tape',
    icon: 'eye',
    enabled: () => isWritable() && currentPageHasTape(false),
    run: () => {
      if (!isWritable()) return;
      const pageId = ctx.pages.currentId();
      if (pageId === null) return;
      const res = ctx.pages.edit(pageId, s.tapeRevealAll ?? 'Reveal all tape', (page) =>
        setAllTapeRevealed(page, true),
      );
      if (res !== null && res.value > 0) {
        ctx.announce(s.tapeRevealed ?? 'Tape revealed');
      }
    },
  });

  register({
    id: 'tape.hideAll',
    group: 'pages',
    title: s.tapeHideAll ?? 'Hide all tape',
    icon: 'eye-off',
    enabled: () => isWritable() && currentPageHasTape(true),
    run: () => {
      if (!isWritable()) return;
      const pageId = ctx.pages.currentId();
      if (pageId === null) return;
      const res = ctx.pages.edit(pageId, s.tapeHideAll ?? 'Hide all tape', (page) =>
        setAllTapeRevealed(page, false),
      );
      if (res !== null && res.value > 0) {
        ctx.announce(s.tapeHidden ?? 'Tape hidden');
      }
    },
  });

  syncPageObserver();
  cleanups.push(
    ctx.engine.subscribe('tool', () => {
      ctx.actions.changed();
    }),
    ctx.engine.subscribe('status', () => {
      ctx.actions.changed();
    }),
    ctx.engine.subscribe('page', () => {
      syncPageObserver();
      ctx.actions.changed();
    }),
    ctx.pages.subscribe(() => {
      syncPageObserver();
      ctx.actions.changed();
    }),
  );

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (tapeAnnouncers.get(ctx.engine) === announce) {
        tapeAnnouncers.delete(ctx.engine);
      }
      unsubObservedPage?.();
      unsubObservedPage = null;
      for (const off of cleanups.reverse()) off();
    },
  };
};
