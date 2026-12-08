import type { ActionContext, EngineExtensionContext } from '@/engine';
import type { Unsubscribe } from '@/lib/pure/geometry';
import { t } from '@/ui/strings';
import type { PageOpsDeps } from './operations';
import { getPageMarginGeometry } from './sizes';
import type { NavigatorTab, TemplatesController } from './state';

function loadOps() {
  return import('./operations');
}

function isWritable(ctx: EngineExtensionContext): boolean {
  return !ctx.engine.getSnapshot('status').readOnly && ctx.pages.notebook() !== null;
}

function resolvePositionalPageId(
  engineCtx: EngineExtensionContext,
  actionCtx: ActionContext,
  explicitPageId?: string,
): string | null {
  if (explicitPageId) return explicitPageId;
  if (actionCtx.point) {
    const hit = engineCtx.pages.pageAt(actionCtx.point);
    if (hit) return hit.pageId;
  }
  return engineCtx.pages.currentId();
}

/**
 * Registers the 12 B4 page actions on `ctx.actions` for one engine instance (N7, J12).
 * None declares `Escape` or `Space`. Returned unsubscribe removes all 12 on `destroy()`.
 */
export function registerPageActions(
  ctx: EngineExtensionContext,
  controller: TemplatesController,
  deps: PageOpsDeps,
): Unsubscribe {
  const unsubs: Unsubscribe[] = [];

  // 1. page.insertAfter
  unsubs.push(
    ctx.actions.register<{ readonly pageId?: string } | undefined>({
      id: 'page.insertAfter',
      title: t('pages.insertAfter'),
      icon: 'file-plus',
      group: 'pages',
      enabled: () => isWritable(ctx),
      async run(actionCtx, args) {
        const anchorPageId = resolvePositionalPageId(ctx, actionCtx, args?.pageId);
        const { insertPage } = await loadOps();
        insertPage(ctx, { position: 'after', anchorPageId });
      },
    }),
  );

  // 2. page.insertBefore
  unsubs.push(
    ctx.actions.register<{ readonly pageId?: string } | undefined>({
      id: 'page.insertBefore',
      title: t('pages.insertBefore'),
      icon: 'file-plus',
      group: 'pages',
      enabled: () => isWritable(ctx),
      async run(actionCtx, args) {
        const anchorPageId = resolvePositionalPageId(ctx, actionCtx, args?.pageId);
        const { insertPage } = await loadOps();
        insertPage(ctx, { position: 'before', anchorPageId });
      },
    }),
  );

  // 3. page.delete
  unsubs.push(
    ctx.actions.register<{ readonly pageIds?: readonly string[] } | undefined>({
      id: 'page.delete',
      title: t('pages.deletePage'),
      icon: 'trash',
      group: 'pages',
      enabled: () => {
        if (!isWritable(ctx)) return false;
        return ctx.pages.list().length > 1;
      },
      async run(_actionCtx, args) {
        const cur = ctx.pages.currentId();
        const ids = args?.pageIds ?? (cur !== null ? [cur] : []);
        const { softDeletePages } = await loadOps();
        softDeletePages(ctx, ids);
      },
    }),
  );

  // 4. page.paperTemplate
  unsubs.push(
    ctx.actions.register<{ readonly pageId?: string } | undefined>({
      id: 'page.paperTemplate',
      title: t('editor.paperTemplate'),
      icon: 'notebook',
      group: 'pages',
      enabled: () => isWritable(ctx),
      run(actionCtx, args) {
        const targetId = resolvePositionalPageId(ctx, actionCtx, args?.pageId);
        controller.openPaperSheet(targetId);
      },
    }),
  );

  // 5. page.duplicate
  unsubs.push(
    ctx.actions.register<{ readonly pageIds?: readonly string[] } | undefined>({
      id: 'page.duplicate',
      title: t('pages.duplicatePage'),
      icon: 'copy',
      group: 'pages',
      enabled: () => isWritable(ctx) && ctx.pages.list().length > 0,
      async run(_actionCtx, args) {
        const cur = ctx.pages.currentId();
        const ids = args?.pageIds ?? (cur !== null ? [cur] : []);
        const { duplicatePages } = await loadOps();
        await duplicatePages(ctx, deps, ids);
      },
    }),
  );

  // 6. page.moveUp
  unsubs.push(
    ctx.actions.register<{ readonly pageId?: string } | undefined>({
      id: 'page.moveUp',
      title: t('pages.moveUp'),
      icon: 'arrow-up',
      group: 'pages',
      enabled: () => {
        if (!isWritable(ctx)) return false;
        const currentId = ctx.pages.currentId();
        if (!currentId) return false;
        return ctx.pages.indexOf(currentId) > 0;
      },
      async run(_actionCtx, args) {
        const pageId = args?.pageId ?? ctx.pages.currentId();
        if (pageId) {
          const { movePageRelative } = await loadOps();
          movePageRelative(ctx, pageId, 'up');
        }
      },
    }),
  );

  // 7. page.moveDown
  unsubs.push(
    ctx.actions.register<{ readonly pageId?: string } | undefined>({
      id: 'page.moveDown',
      title: t('pages.moveDown'),
      icon: 'arrow-down',
      group: 'pages',
      enabled: () => {
        if (!isWritable(ctx)) return false;
        const currentId = ctx.pages.currentId();
        if (!currentId) return false;
        const idx = ctx.pages.indexOf(currentId);
        return idx >= 0 && idx < ctx.pages.list().length - 1;
      },
      async run(_actionCtx, args) {
        const pageId = args?.pageId ?? ctx.pages.currentId();
        if (pageId) {
          const { movePageRelative } = await loadOps();
          movePageRelative(ctx, pageId, 'down');
        }
      },
    }),
  );

  // 8. page.reorder
  unsubs.push(
    ctx.actions.register<{ readonly pageId: string; readonly beforePageId: string | null }>({
      id: 'page.reorder',
      title: t('pages.reorderPage'),
      group: 'pages',
      enabled: () => isWritable(ctx) && ctx.pages.list().length > 1,
      async run(_actionCtx, args) {
        if (typeof args.pageId !== 'string') return;
        const { reorderPage } = await loadOps();
        reorderPage(ctx, args.pageId, args.beforePageId);
      },
    }),
  );

  // 9. page.goTo
  unsubs.push(
    ctx.actions.register<
      | {
          readonly pageId?: string;
          readonly pageNumber?: number;
          readonly recordReturn?: boolean;
        }
      | undefined
    >({
      id: 'page.goTo',
      title: t('pages.goToPage'),
      icon: 'file-text',
      group: 'pages',
      enabled: () => ctx.pages.list().length > 0,
      run(_actionCtx, args) {
        if (!args) return;
        const list = ctx.pages.list();
        let targetId: string | null = null;
        let targetNumber = 0;

        if (args.pageId) {
          const idx = list.findIndex((p) => p.id === args.pageId);
          if (idx >= 0) {
            targetId = args.pageId;
            targetNumber = idx + 1;
          }
        } else if (typeof args.pageNumber === 'number' && Number.isFinite(args.pageNumber)) {
          const clamped = Math.max(1, Math.min(list.length, Math.floor(args.pageNumber)));
          const entry = list[clamped - 1];
          if (entry) {
            targetId = entry.id;
            targetNumber = clamped;
          }
        }

        if (!targetId) return;

        const prevId = ctx.pages.currentId();
        const prevIdx = prevId ? list.findIndex((p) => p.id === prevId) : -1;

        if (args.recordReturn && prevId && prevIdx >= 0 && prevId !== targetId) {
          controller.setReturnTarget({ pageId: prevId, pageNumber: prevIdx + 1 });
        } else {
          controller.setReturnTarget(null);
        }

        ctx.pages.scrollToPage(targetId, { smooth: true });
        ctx.announce(t('pages.jumpedToPage', { page: String(targetNumber) }));
      },
    }),
  );

  // 10. page.toggleBookmark
  unsubs.push(
    ctx.actions.register<{ readonly pageId?: string; readonly label?: string } | undefined>({
      id: 'page.toggleBookmark',
      title: t('pages.bookmark'),
      icon: 'bookmark',
      group: 'pages',
      enabled: () => isWritable(ctx) && ctx.pages.list().length > 0,
      checked: () => {
        const id = ctx.pages.currentId();
        if (!id) return false;
        return ctx.pages.record(id)?.bookmarked === true;
      },
      async run(_actionCtx, args) {
        const pageId = args?.pageId ?? ctx.pages.currentId();
        if (pageId) {
          const { toggleBookmark } = await loadOps();
          toggleBookmark(ctx, pageId, args?.label);
        }
      },
    }),
  );

  // 11. page.navigatorToggle
  unsubs.push(
    ctx.actions.register<
      { readonly tab?: NavigatorTab; readonly gridManager?: boolean } | undefined
    >({
      id: 'page.navigatorToggle',
      title: t('pages.openNavigator'),
      icon: 'panel-right',
      group: 'pages',
      enabled: () => true,
      checked: () => controller.getSnapshot().navigatorOpen,
      run(_actionCtx, args) {
        const snap = controller.getSnapshot();
        if (args?.tab || args?.gridManager !== undefined) {
          controller.setNavigatorOpen(true, {
            ...(args.tab ? { tab: args.tab } : {}),
            ...(args.gridManager !== undefined ? { gridOpen: args.gridManager } : {}),
          });
        } else {
          controller.setNavigatorOpen(!snap.navigatorOpen);
        }
      },
    }),
  );

  // 12. page.toggleRightMargin
  unsubs.push(
    ctx.actions.register<{ readonly pageId?: string; readonly force?: boolean } | undefined>({
      id: 'page.toggleRightMargin',
      title: t('editor.expandRightMargin'),
      icon: 'columns-2',
      group: 'pages',
      enabled: () => isWritable(ctx) && ctx.pages.currentId() !== null,
      checked: () => {
        const id = ctx.pages.currentId();
        const page = id ? ctx.pages.record(id) : null;
        return page ? getPageMarginGeometry(page).active : false;
      },
      async run(_actionCtx, args) {
        const pageId = args?.pageId ?? ctx.pages.currentId();
        if (!pageId) return;
        const { toggleRightMargin } = await loadOps();
        await toggleRightMargin(ctx, deps, controller, pageId, {
          ...(args?.force !== undefined ? { force: args.force } : {}),
        });
      },
    }),
  );

  return () => {
    for (let i = unsubs.length - 1; i >= 0; i--) {
      unsubs[i]?.();
    }
  };
}
