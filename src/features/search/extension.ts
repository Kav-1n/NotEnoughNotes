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

/** Off-screen hits closer than this margin to the viewport edge are revealed with it (px). */
const REVEAL_MARGIN_PX = 48;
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

function contains(outer: ClientRect, inner: ClientRect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

function isFindChord(event: KeyboardEvent): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.isComposing &&
    event.key.toLowerCase() === 'g'
  );
}

export function createFindExtension(deps: FindExtensionDeps) {
  return (ctx: EngineExtensionContext): EngineExtension => {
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

    function viewRect(): ClientRect {
      const r = ctx.overlay.element.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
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
      let doneX = 0;
      let doneY = 0;
      const tick = (now: number): void => {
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
        const view = viewRect();
        if (mode === 'nearest') {
          if (!contains(view, rect)) ctx.camera.reveal(rect, { marginPx: REVEAL_MARGIN_PX });
          return;
        }
        const dy = rect.y + rect.h / 2 - (view.y + view.h / 2);
        const offX = rect.x < view.x || rect.x + rect.w > view.x + view.w;
        const dx = offX ? rect.x + rect.w / 2 - (view.x + view.w / 2) : 0;
        pan(dx, dy, view.h);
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

    const hasHits = (): boolean => {
      const snap = controller.getSnapshot();
      return snap.open && snap.total > 0;
    };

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

    // ⌘G / ⇧⌘G until B12's keymap lands: B12 handles declared chords in the capture phase and prevents the default,
    // so this bubble-phase listener steps aside then (it also ignores events another handler took).
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || !isFindChord(event) || !hasHits()) return;
      event.preventDefault();
      void ctx.actions.invoke(event.shiftKey ? 'find.prev' : 'find.next', {
        screen: 'editor',
        source: 'keyboard',
      });
    };
    const onPointerDown = (): void => {
      cancelMotion();
    };

    let lastTotal = -1;
    let lastOpen = false;
    const offs = [
      ctx.actions.register(openAction),
      ctx.actions.register(nextAction),
      ctx.actions.register(prevAction),
      controller.subscribe(() => {
        const snap = controller.getSnapshot();
        if (snap.total === lastTotal && snap.open === lastOpen) return;
        lastTotal = snap.total;
        lastOpen = snap.open;
        ctx.actions.changed();
      }),
      bindFind(ctx.engine, controller),
    ];
    win?.addEventListener('keydown', onKeyDown);
    const viewport = ctx.overlay.element.parentElement;
    viewport?.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    viewport?.addEventListener('wheel', onPointerDown, { capture: true, passive: true });

    const reveal = takePendingReveal(ctx.notebookId);
    if (reveal !== null) controller.open({ query: reveal.query, pageId: reveal.pageId });

    return {
      destroy() {
        cancelMotion();
        win?.removeEventListener('keydown', onKeyDown);
        viewport?.removeEventListener('pointerdown', onPointerDown, { capture: true });
        viewport?.removeEventListener('wheel', onPointerDown, { capture: true });
        for (const off of offs.reverse()) off();
        highlights.destroy();
        controller.destroy();
      },
    };
  };
}
