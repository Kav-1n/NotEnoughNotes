/**
 * The `'b10.find'` engine extension (B10 items 6 and 7): one find controller and its highlights per engine, the
 * `find.inNotebook`, `find.next` and `find.prev` actions, the camera jump and a Library result's pending reveal.
 */
import type { Action } from '@/engine/actions/types';
import type { ClientRect, EngineExtension, EngineExtensionContext } from '@/engine/types';
import type { ModelContext } from '@/model';
import type { DocStore, LocalStore } from '@/storage';
import { t } from '@/ui/strings';
import { FIND_JUMP_MS } from './constants';
import {
  bindFind,
  createFindController,
  type FindController,
  type FindHit,
  type FindReaders,
  type ShowMode,
} from './find';
import { createHighlights } from './highlights';
import { takePendingReveal } from './reveal';
import { readHwrLines, readPageTyped, readPdfText, typedTextOf } from './sources';
import type { SearchClient } from './types';

export interface FindExtensionDeps {
  readonly search: Pick<SearchClient, 'find' | 'subscribeIndex'>;
  readonly docStore: Pick<DocStore, 'open' | 'release'>;
  readonly store: LocalStore;
  readonly model: ModelContext;
}

/** A hit that is off screen or under the find bar is brought this far inside the readable area (px). */
const REVEAL_MARGIN_PX = 48;
/** The find bar's root (`FindBar.tsx`): the hits above its bottom edge are covered. */
const FIND_BAR_SELECTOR = '[data-find-bar="true"]';
/** A jump further than this many viewport heights is instant (no long smooth scroll). */
const MAX_ANIMATED_SCREENS = 3;
/** Frames to wait for a page to lay out after `scrollToPage`. */
const LAYOUT_RETRIES = 6;

/** The readout text (`search.hitCount` or `search.noMatches`), also what `ctx.announce` reads. */
export function readoutText(index: number, total: number): string {
  if (total === 0 || index < 0) return t('search.noMatches');
  return t('search.hitCount', { current: String(index + 1), total: String(total) });
}

function easeOut(p: number): number {
  return 1 - (1 - p) ** 3;
}

/**
 * The pan along one axis that brings `[start, start + size]` inside `[lo, hi]`, `margin` px clear of the edge it
 * crossed: 0 when it is inside already. An item longer than the range keeps its start in view.
 */
export function nearestPan(
  start: number,
  size: number,
  lo: number,
  hi: number,
  margin: number,
): number {
  if (start >= lo && start + size <= hi) return 0;
  const m = Math.min(margin, (hi - lo) / 4);
  if (start < lo) return start - (lo + m);
  return Math.min(start - (lo + m), start + size - (hi - m));
}

export interface MountedFindRuntime {
  readonly controller: FindController;
  readonly destroy: () => void;
}

export function mountFindRuntime(
  deps: FindExtensionDeps,
  ctx: EngineExtensionContext,
  onActionsChanged: () => void,
): MountedFindRuntime {
  const win = ctx.overlay.element.ownerDocument.defaultView;
  const sourceDeps = { docStore: deps.docStore, store: deps.store, model: deps.model };
  const readers: FindReaders = {
    typed(pageId) {
      const live = ctx.pages.page(pageId);
      return live ? Promise.resolve(typedTextOf(live)) : readPageTyped(sourceDeps, pageId);
    },
    pdf(pageId) {
      const pdf = ctx.pages.record(pageId)?.pdf;
      return pdf ? readPdfText(deps.store, pdf) : Promise.resolve(null);
    },
    hwr: (pageId) => readHwrLines(deps.store, pageId),
  };

  let animation = 0;
  let retry = 0;
  function cancelMotion(): void {
    if (animation !== 0) win?.cancelAnimationFrame(animation);
    if (retry !== 0) win?.cancelAnimationFrame(retry);
    animation = 0;
    retry = 0;
  }

  /**
   * Where a hit can be read, in client px: the view inside the visual viewport (above an on-screen keyboard) and
   * below the find bar. All of the band above the bar's bottom edge counts as covered, because the editor's toolbar
   * sits above the bar at every width. Falls back to the whole view when nothing is left.
   */
  function readableRect(): ClientRect {
    const doc = ctx.overlay.element.ownerDocument;
    const view = ctx.overlay.element.getBoundingClientRect();
    let left = view.left;
    let top = view.top;
    let right = view.right;
    let bottom = view.bottom;
    const vv = win?.visualViewport;
    if (vv) {
      left = Math.max(left, vv.offsetLeft);
      top = Math.max(top, vv.offsetTop);
      right = Math.min(right, vv.offsetLeft + vv.width);
      bottom = Math.min(bottom, vv.offsetTop + vv.height);
    }
    const bar = doc.querySelector(FIND_BAR_SELECTOR)?.getBoundingClientRect();
    if (bar !== undefined && bar.height > 0) top = Math.max(top, bar.bottom);
    if (right <= left || bottom <= top) {
      return { x: view.left, y: view.top, w: view.width, h: view.height };
    }
    return { x: left, y: top, w: right - left, h: bottom - top };
  }

  /** One pan of `(dx, dy)` px: animated with the smooth-spring duration, instant under Reduced Motion. */
  function pan(dx: number, dy: number, viewHeight: number): void {
    const instant =
      ctx.camera.reducedMotion ||
      win === null ||
      Math.abs(dy) > viewHeight * MAX_ANIMATED_SCREENS ||
      (Math.abs(dx) < 1 && Math.abs(dy) < 1);
    if (instant) {
      ctx.camera.panBy(dx, dy);
      return;
    }
    const start = win.performance.now();
    const holds = ctx.camera.holdCount;
    let doneX = 0;
    let doneY = 0;
    const tick = (now: number): void => {
      // The Pencil stopped the page (PEN-STOP): the jump ends where it is.
      if (ctx.camera.holdCount !== holds) {
        animation = 0;
        return;
      }
      const p = Math.min(1, (now - start) / FIND_JUMP_MS);
      const e = easeOut(p);
      const stepX = dx * e - doneX;
      const stepY = dy * e - doneY;
      doneX += stepX;
      doneY += stepY;
      ctx.camera.panBy(stepX, stepY);
      animation = p < 1 ? win.requestAnimationFrame(tick) : 0;
    };
    animation = win.requestAnimationFrame(tick);
  }

  function show(hit: FindHit, mode: ShowMode): void {
    cancelMotion();
    let tries = 0;
    const attempt = (): void => {
      retry = 0;
      const rect = highlights.rectOf(hit);
      if (rect === null) {
        // Not laid out (far away): bring its page in, then centre once it has a layout.
        if (tries === 0) ctx.pages.scrollToPage(hit.pageId, { smooth: false });
        if (tries++ < LAYOUT_RETRIES && win !== null) retry = win.requestAnimationFrame(attempt);
        return;
      }
      const area = readableRect();
      if (mode === 'nearest') {
        // The least move that clears the edges, the bar and the keyboard; nothing when the hit reads already.
        const dx = nearestPan(rect.x, rect.w, area.x, area.x + area.w, REVEAL_MARGIN_PX);
        const dy = nearestPan(rect.y, rect.h, area.y, area.y + area.h, REVEAL_MARGIN_PX);
        if (dx !== 0 || dy !== 0) ctx.camera.panBy(dx, dy);
        return;
      }
      const dy = rect.y + rect.h / 2 - (area.y + area.h / 2);
      const offX = rect.x < area.x || rect.x + rect.w > area.x + area.w;
      const dx = offX ? rect.x + rect.w / 2 - (area.x + area.w / 2) : 0;
      pan(dx, dy, area.h);
    };
    attempt();
  }

  const controller: FindController = createFindController({
    notebookId: ctx.notebookId,
    client: deps.search,
    readers,
    currentPageId: () => ctx.pages.currentId(),
    pageNo: (pageId) => ctx.pages.indexOf(pageId) + 1,
    show,
    announce: (index, total) => {
      ctx.announce(readoutText(index, total));
    },
  });

  const highlights = createHighlights({
    overlay: ctx.overlay.element,
    camera: ctx.camera,
    pages: ctx.pages,
    stroke: (pageId, strokeId) => ctx.hit.stroke(pageId, strokeId),
    controller,
    ...(win === null
      ? {}
      : {
          requestFrame: (cb: () => void) => win.requestAnimationFrame(cb),
          cancelFrame: (handle: number) => {
            win.cancelAnimationFrame(handle);
          },
        }),
  });

  const onPointerDown = (): void => {
    cancelMotion();
  };

  let lastTotal = -1;
  let lastOpen = false;
  const offs = [
    controller.subscribe(() => {
      const snap = controller.getSnapshot();
      if (snap.total === lastTotal && snap.open === lastOpen) return;
      lastTotal = snap.total;
      lastOpen = snap.open;
      onActionsChanged();
    }),
    bindFind(ctx.engine, controller),
  ];
  const viewport = ctx.overlay.element.parentElement;
  viewport?.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
  viewport?.addEventListener('wheel', onPointerDown, { capture: true, passive: true });

  return {
    controller,
    destroy() {
      cancelMotion();
      viewport?.removeEventListener('pointerdown', onPointerDown, { capture: true });
      viewport?.removeEventListener('wheel', onPointerDown, { capture: true });
      for (const off of offs.reverse()) off();
      highlights.destroy();
      controller.destroy();
    },
  };
}

export function createFindExtension(deps: FindExtensionDeps) {
  return (ctx: EngineExtensionContext): EngineExtension => {
    const runtime = mountFindRuntime(deps, ctx, () => {
      ctx.actions.changed();
    });
    const { controller } = runtime;

    const hasHits = (): boolean => {
      const snap = controller.getSnapshot();
      return snap.open && snap.total > 0;
    };

    // No chord: B12's `find.open` stays the only ⌘F binding and runs this action in the editor (ruling R8).
    const openAction: Action<{ readonly query?: string } | undefined> = {
      id: 'find.inNotebook',
      title: t('editor.findInNotebook'),
      icon: 'file-search',
      group: 'find',
      enabled: () => true,
      run: (_ctx, args) => {
        controller.open(args?.query !== undefined ? { query: args.query } : {});
      },
    };
    const nextAction: Action = {
      id: 'find.next',
      title: t('search.nextMatch'),
      icon: 'chevron-down',
      group: 'find',
      shortcuts: [{ key: 'g', mod: true }],
      inEditable: true,
      enabled: hasHits,
      run: () => {
        controller.next();
      },
    };
    const prevAction: Action = {
      id: 'find.prev',
      title: t('search.prevMatch'),
      icon: 'chevron-up',
      group: 'find',
      shortcuts: [{ key: 'g', mod: true, shift: true }],
      inEditable: true,
      enabled: hasHits,
      run: () => {
        controller.prev();
      },
    };

    const offs = [
      ctx.actions.register(openAction),
      ctx.actions.register(nextAction),
      ctx.actions.register(prevAction),
    ];

    const reveal = takePendingReveal(ctx.notebookId);
    if (reveal !== null) controller.open({ query: reveal.query, pageId: reveal.pageId });

    return {
      destroy() {
        for (const off of offs.reverse()) off();
        runtime.destroy();
      },
    };
  };
}
