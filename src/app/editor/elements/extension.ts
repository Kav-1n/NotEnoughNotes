/**
 * `b3e.elements` engine extension (B3e, INK-10):
 * - Registers `elements.open`, `selection.saveAsElement`, and `elements.stamp` actions.
 * - Handles saving a lasso selection to `lib.elements` with E2 caps and E3 single-toast + Rename flow.
 * - Handles stamping an element onto a page in one `history.run('elements.stamp', ...)` step with
 *   fresh IDs, monotonic HLCs, `+16 pt` cascade offset, and optional Active color override.
 * - Exposes `window.__nen.elements` in `e2e` builds.
 */
import type { Point } from '@/ink';
import {
  buildStampedStrokes,
  extractElementFromSelection,
  selectionHasSavableInk,
  STAMP_CASCADE_OFFSET_PT,
} from '@/engine/elements';
import type { EngineExtension, EngineExtensionContext } from '@/engine/types';
import { ElementLimitError, pageDocId, type LibraryAccessor } from '@/model';
import { t } from '@/ui/strings';
import {
  closeElementsPopover,
  getElementsUiState,
  openElementsPopover,
  registerSaveToastDismiss,
  setElementsDraggingId,
  setLastStampSpot,
  type ElementColorMode,
} from './store';
import { elementsText, showElementsToast } from './strings';

export const ELEMENT_DRAG_MIME = 'application/x-nen-element';

export interface StampElementArgs {
  readonly elementId: string;
  /** Optional client-space target point (e.g. from canvas context menu or drag-drop). */
  readonly point?: Point | null;
  readonly colorMode?: ElementColorMode;
}

export interface ElementsExtensionDeps {
  readonly library: LibraryAccessor;
}

interface NenElementsHooks {
  open(): void;
  count(): number;
  stampFirst(): boolean;
}

declare global {
  interface NenTestHooks {
    elements?: NenElementsHooks;
  }
}

function resolveActivePenColor(ctx: EngineExtensionContext): string | null {
  const snap = ctx.engine.getSnapshot('toolSettings');
  const penType = snap.penType ?? 'ballpoint';
  const style = snap.styles[penType];
  return style?.color ?? null;
}

function resolveStampTarget(
  ctx: EngineExtensionContext,
  clientPoint: Point | null | undefined,
): { readonly pageId: string; readonly centerPt: Point; readonly cascade: boolean } | null {
  if (clientPoint !== null && clientPoint !== undefined) {
    const hit = ctx.pages.pageAt(clientPoint);
    if (hit !== null) {
      return { pageId: hit.pageId, centerPt: hit.at, cascade: true };
    }
  }

  // Try the visible overlay centre first (matches images & paste: always hits the page under the
  // viewport centre even when the viewport top is still on the previous page).
  const rect = ctx.overlay.element.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    const centerHit = ctx.pages.pageAt({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
    if (centerHit !== null) {
      return { pageId: centerHit.pageId, centerPt: centerHit.at, cascade: true };
    }
  }

  // Fallback when overlay is unmeasured or centre lies in a page gap: current page centre.
  const pageId = ctx.pages.currentId();
  if (pageId === null) {
    return null;
  }
  const pageRec = ctx.pages.record(pageId);
  if (pageRec === null) {
    return null;
  }
  return {
    pageId,
    centerPt: { x: pageRec.size.w / 2, y: pageRec.size.h / 2 },
    cascade: true,
  };
}

export function createElementsExtension(
  ctx: EngineExtensionContext,
  deps: ElementsExtensionDeps,
): EngineExtension {
  const { library } = deps;

  const isNotebookReadOnly = (): boolean => ctx.engine.getSnapshot('status').readOnly;
  const isLibReadOnly = (): boolean => ctx.model.isReadOnly('lib');
  const isPageReadOnly = (pageId: string): boolean => ctx.model.isReadOnly(pageDocId(pageId));

  const hasSavableSelection = (): boolean => {
    const sel = ctx.selection.get();
    if (sel.empty || sel.pageId === null || !sel.hasInk) {
      return false;
    }
    const page = ctx.pages.page(sel.pageId);
    if (page === null) {
      return false;
    }
    return selectionHasSavableInk(page, sel.strokeIds);
  };

  const canStampCurrent = (clientPoint?: Point | null): boolean => {
    if (isNotebookReadOnly() || isLibReadOnly() || library.elements.list().length === 0) {
      return false;
    }
    const target = resolveStampTarget(ctx, clientPoint);
    if (target === null) {
      return false;
    }
    return !isPageReadOnly(target.pageId);
  };

  const stampElement = (args: StampElementArgs | undefined, actionPoint?: Point): boolean => {
    if (
      isNotebookReadOnly() ||
      isLibReadOnly() ||
      args === undefined ||
      typeof args.elementId !== 'string'
    ) {
      return false;
    }
    const element = library.elements.get(args.elementId);
    if (element === null) {
      return false;
    }
    const target = resolveStampTarget(ctx, args.point ?? actionPoint ?? null);
    if (target === null || isPageReadOnly(target.pageId)) {
      return false;
    }
    const pageRec = ctx.pages.record(target.pageId);
    if (pageRec === null) {
      return false;
    }

    // Consecutive stamps at the same spot step by +16 pt (B3e §5).
    const prevSpot = getElementsUiState().lastStampSpot;
    let centerPt = target.centerPt;
    let nextCount = 0;
    if (
      target.cascade &&
      prevSpot !== null &&
      prevSpot.pageId === target.pageId &&
      Math.abs(prevSpot.x - target.centerPt.x) < 1 &&
      Math.abs(prevSpot.y - target.centerPt.y) < 1
    ) {
      nextCount = prevSpot.count + 1;
      centerPt = {
        x: target.centerPt.x + nextCount * STAMP_CASCADE_OFFSET_PT,
        y: target.centerPt.y + nextCount * STAMP_CASCADE_OFFSET_PT,
      };
    }

    const mode = args.colorMode ?? getElementsUiState().colorMode;
    const colorOverride = mode === 'active' ? resolveActivePenColor(ctx) : null;

    const stamped = buildStampedStrokes(
      element,
      centerPt,
      pageRec.size,
      { ids: ctx.ids, hlc: ctx.hlc },
      colorOverride,
    );
    if (stamped.strokeIds.length === 0) {
      return false;
    }

    const result = ctx.pages.edit(target.pageId, 'elements.stamp', (page) => {
      for (let i = 0; i < stamped.strokeIds.length; i++) {
        const strokeId = stamped.strokeIds[i];
        const bytes = stamped.encodedStrokes[i];
        if (strokeId !== undefined && bytes !== undefined) {
          page.setStroke(strokeId, bytes);
        }
      }
    });
    if (result === null) {
      return false;
    }

    setLastStampSpot({
      pageId: target.pageId,
      x: target.centerPt.x,
      y: target.centerPt.y,
      count: nextCount,
    });
    ctx.selection.set({
      empty: false,
      pageId: target.pageId,
      strokeIds: stamped.strokeIds,
      itemIds: [],
    });
    ctx.announce(elementsText('elements.stampedAnnounce', { name: element.name }));
    return true;
  };

  const unsubs: (() => void)[] = [];

  unsubs.push(
    ctx.actions.register({
      id: 'elements.open',
      group: 'tools',
      title: t('editor.elements'),
      icon: 'sticker',
      enabled: () => true,
      run: (actionCtx) => {
        const pt = actionCtx.point ?? null;
        openElementsPopover({
          anchorPoint: pt,
          stampPoint: actionCtx.source === 'menu' ? pt : null,
        });
      },
    }),
  );

  unsubs.push(
    ctx.actions.register({
      id: 'selection.saveAsElement',
      group: 'edit',
      title: t('selection.addToElements'),
      icon: 'sticker',
      enabled: () => !isNotebookReadOnly() && !isLibReadOnly() && hasSavableSelection(),
      run: () => {
        if (isNotebookReadOnly() || isLibReadOnly()) {
          return;
        }
        const sel = ctx.selection.get();
        if (sel.empty || sel.pageId === null || !sel.hasInk) {
          return;
        }
        const page = ctx.pages.page(sel.pageId);
        if (page === null) {
          return;
        }

        try {
          const extracted = extractElementFromSelection(page, sel.strokeIds, sel.itemIds);
          if (extracted === null) {
            return;
          }
          const existingCount = library.elements.list().length;
          const defaultName = elementsText('elements.defaultName', { index: existingCount + 1 });
          const created = library.elements.create({
            name: defaultName,
            bounds: extracted.bounds,
            strokes: extracted.strokes,
          });

          // E3 + Nit 10: save at once without opening the popover; show one toast with a Rename
          // action (ToastPill already announces into the polite live region, so do not double-announce).
          const renameAction = {
            key: 'elements.renameAction' as const,
            run: () => {
              openElementsPopover({ renamingId: created.id });
            },
          };
          const dismiss = extracted.skippedNonInk
            ? showElementsToast({
                key: 'elements.savedSkippedNonInkNotice',
                params: { name: created.name },
                action: renameAction,
              })
            : showElementsToast({
                key: 'elements.savedAnnounce',
                params: { name: created.name },
                action: renameAction,
              });
          registerSaveToastDismiss(created.id, dismiss);
        } catch (err) {
          if (err instanceof ElementLimitError) {
            showElementsToast({
              key:
                err.kind === 'tooLarge' ? 'elements.tooLargeNotice' : 'elements.limitReachedNotice',
              tone: 'danger',
            });
            return;
          }
          throw err;
        }
      },
    }),
  );

  unsubs.push(
    ctx.actions.register<StampElementArgs | undefined>({
      id: 'elements.stamp',
      group: 'edit',
      title: elementsText('elements.stamp'),
      icon: 'sticker',
      enabled: (actionCtx) => canStampCurrent(actionCtx.point),
      run: (actionCtx, args) => {
        const ok = stampElement(args, actionCtx.point);
        if (!ok) {
          showElementsToast({ key: 'elements.stampFailedNotice', tone: 'neutral' });
        }
      },
    }),
  );

  // R1 (capture phase on viewport, matching images): accept dragged Element cards over the canvas
  // `.world`; cancelled drags or drops back on the popover never reach the viewport and never stamp.
  const dropTarget = ctx.overlay.element.parentElement ?? ctx.overlay.element;
  const isElementDrag = (dt: DataTransfer | null): boolean =>
    Boolean(dt?.types.includes(ELEMENT_DRAG_MIME)) || getElementsUiState().draggingId !== null;
  const onDragOver = (ev: DragEvent): void => {
    if (!isElementDrag(ev.dataTransfer) || isNotebookReadOnly() || isLibReadOnly()) return;
    if (ctx.pages.pageAt({ x: ev.clientX, y: ev.clientY }) === null) {
      if (ev.dataTransfer !== null) {
        ev.dataTransfer.dropEffect = 'none';
      }
      return;
    }
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.dataTransfer !== null) {
      ev.dataTransfer.dropEffect = 'copy';
    }
  };
  const onDrop = (ev: DragEvent): void => {
    const mimeId = ev.dataTransfer?.getData(ELEMENT_DRAG_MIME) ?? '';
    const elementId = mimeId !== '' ? mimeId : (getElementsUiState().draggingId ?? '');
    if (elementId === '') return;
    ev.preventDefault();
    ev.stopPropagation();
    setElementsDraggingId(null);
    const dropPt = { x: ev.clientX, y: ev.clientY };
    if (ctx.pages.pageAt(dropPt) === null) return;
    const ok = stampElement({ elementId, point: dropPt });
    closeElementsPopover();
    if (!ok) {
      showElementsToast({ key: 'elements.stampFailedNotice', tone: 'neutral' });
    }
  };
  dropTarget.addEventListener('dragover', onDragOver, true);
  dropTarget.addEventListener('drop', onDrop, true);
  unsubs.push(() => {
    dropTarget.removeEventListener('dragover', onDragOver, true);
    dropTarget.removeEventListener('drop', onDrop, true);
  });

  unsubs.push(
    ctx.engine.subscribe('selection', () => {
      ctx.actions.changed();
    }),
    ctx.engine.subscribe('status', () => {
      ctx.actions.changed();
    }),
    library.observe((change) => {
      if (
        change.elements.added.length > 0 ||
        change.elements.removed.length > 0 ||
        change.elements.updated.length > 0
      ) {
        ctx.actions.changed();
      }
    }),
  );

  let e2eHooks: NenElementsHooks | undefined;
  if (import.meta.env.MODE === 'e2e' && typeof window !== 'undefined' && window.__nen) {
    e2eHooks = {
      open: () => {
        openElementsPopover();
      },
      count: () => library.elements.list().length,
      stampFirst: () => {
        const first = library.elements.list()[0];
        if (!first) return false;
        return stampElement({ elementId: first.id });
      },
    };
    window.__nen.elements = e2eHooks;
  }

  return {
    destroy() {
      closeElementsPopover();
      setLastStampSpot(null);
      for (const unsub of unsubs) {
        unsub();
      }
      if (
        e2eHooks !== undefined &&
        typeof window !== 'undefined' &&
        window.__nen?.elements === e2eHooks
      ) {
        delete window.__nen.elements;
      }
    },
  };
}
