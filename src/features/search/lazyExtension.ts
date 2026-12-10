/**
 * Lightweight entry point for the `'b10.find'` extension (T14l).
 * Registers `find.inNotebook`, `find.next` and `find.prev` immediately while keeping
 * `find.ts`, `highlights.ts`, `extension.ts`, `sources.ts` and `text.ts` out of the editor
 * route's static closure until Find is warmed at idle, invoked by shortcut/toolbar, or
 * triggered by a pending Library search reveal.
 */
import type { Action } from '@/engine/actions/types';
import type { EngineExtension, EngineExtensionContext } from '@/engine/types';
import { t } from '@/ui/strings';
import type { FindExtensionDeps, MountedFindRuntime } from './extension';
import type { OpenOptions } from './findBinding';
import { loadFindExtension, peekFindExtension } from './findLoader';
import { takePendingReveal } from './reveal';

export function createLazyFindExtension(deps: FindExtensionDeps) {
  return (ctx: EngineExtensionContext): EngineExtension => {
    let runtime: MountedFindRuntime | null = null;
    let mounting: Promise<MountedFindRuntime | null> | null = null;
    let pendingOpen: OpenOptions | null = null;
    let destroyed = false;

    const attach = (mod: NonNullable<ReturnType<typeof peekFindExtension>>): MountedFindRuntime => {
      if (runtime !== null) return runtime;
      runtime = mod.mountFindRuntime(deps, ctx, () => {
        ctx.actions.changed();
      });
      return runtime;
    };

    const ensureRuntime = (): Promise<MountedFindRuntime | null> => {
      if (destroyed) return Promise.resolve(null);
      if (runtime !== null) return Promise.resolve(runtime);
      const warm = peekFindExtension();
      if (warm !== null) return Promise.resolve(attach(warm));
      mounting ??= loadFindExtension().then((mod) => {
        mounting = null;
        if (destroyed || mod === null) return null;
        return attach(mod);
      });
      return mounting;
    };

    const openLazy = (options: OpenOptions): void | Promise<void> => {
      if (destroyed) return;
      if (runtime !== null) {
        runtime.controller.open(options);
        return;
      }
      const warm = peekFindExtension();
      if (warm !== null) {
        attach(warm).controller.open(options);
        return;
      }
      // Coalesce repeated opens while loading so Find opens once with the latest args.
      pendingOpen = options;
      return ensureRuntime().then((mounted) => {
        const queued = pendingOpen;
        pendingOpen = null;
        if (destroyed || mounted === null || queued === null) return;
        mounted.controller.open(queued);
      });
    };

    const hasHits = (): boolean => {
      if (runtime === null) return false;
      const snap = runtime.controller.getSnapshot();
      return snap.open && snap.total > 0;
    };

    const openAction: Action<{ readonly query?: string } | undefined> = {
      id: 'find.inNotebook',
      title: t('editor.findInNotebook'),
      icon: 'file-search',
      group: 'find',
      enabled: () => true,
      run: (_ctx, args) => openLazy(args?.query !== undefined ? { query: args.query } : {}),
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
        runtime?.controller.next();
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
        runtime?.controller.prev();
      },
    };

    const offs = [
      ctx.actions.register(openAction),
      ctx.actions.register(nextAction),
      ctx.actions.register(prevAction),
    ];

    const reveal = takePendingReveal(ctx.notebookId);
    if (reveal !== null) {
      void openLazy({ query: reveal.query, pageId: reveal.pageId });
    }

    return {
      destroy() {
        if (destroyed) return;
        destroyed = true;
        pendingOpen = null;
        for (const off of offs.reverse()) off();
        runtime?.destroy();
        runtime = null;
      },
    };
  };
}
