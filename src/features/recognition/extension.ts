/**
 * The `'b10.convert'` engine extension (B10 item 12): one Convert controller per engine and the
 * `selection.convertToText` action, which B3s's selection bar shows once it is registered.
 *
 * The heavy conversion logic (`./convert`) is loaded on demand (T14l) and warmed at idle.
 */
import type { Action } from '@/engine/actions/types';
import type { EngineExtension, EngineExtensionContext } from '@/engine/types';
import { t } from '@/ui/strings';
import {
  CLOSED_CONVERT_SNAPSHOT,
  bindConvert,
  hasWritingStroke,
  type ConvertController,
  type ConvertDeps,
  type ConvertHost,
} from './convertBinding';
import { loadConvert, peekConvert } from './convertLoader';

export function createConvertExtension(deps: ConvertDeps) {
  return (ctx: EngineExtensionContext): EngineExtension => {
    const host: ConvertHost = {
      selection: ctx.selection,
      hit: ctx.hit,
      pages: ctx.pages,
      camera: ctx.camera,
      prefs: ctx.prefs,
      readOnly: () => ctx.engine.getSnapshot('status').readOnly,
      subscribeStatus: (listener) => ctx.engine.subscribe('status', listener),
      announce: (message) => {
        ctx.announce(message);
      },
    };

    const listeners = new Set<() => void>();
    let real: ConvertController | null = null;
    let realUnsub: (() => void) | null = null;
    let destroyed = false;
    let lastEnabled = false;
    let pendingStart: Promise<void> | null = null;

    const notifyListeners = (): void => {
      for (const listener of [...listeners]) listener();
    };

    const canStartNow = (): boolean => {
      if (real !== null) return real.canStart();
      if (host.readOnly()) return false;
      const selection = host.selection.get();
      return selection.phase === 'idle' && hasWritingStroke(selection, host.hit);
    };

    const checkEnabled = (): void => {
      if (destroyed || real !== null) return;
      const next = canStartNow();
      if (next !== lastEnabled) {
        lastEnabled = next;
        ctx.actions.changed();
      }
    };

    lastEnabled = canStartNow();
    const preOffs = [host.selection.subscribe(checkEnabled), host.subscribeStatus(checkEnabled)];

    const attachReal = (mod: NonNullable<ReturnType<typeof peekConvert>>): ConvertController => {
      if (real !== null) return real;
      for (const off of preOffs.splice(0)) off();
      real = mod.createConvertController(host, deps, () => {
        ctx.actions.changed();
      });
      realUnsub = real.subscribe(notifyListeners);
      notifyListeners();
      return real;
    };

    const startLazy = (): void | Promise<void> => {
      if (destroyed) return;
      if (real !== null) {
        real.start();
        return;
      }
      const warm = peekConvert();
      if (warm !== null) {
        attachReal(warm).start();
        return;
      }
      pendingStart ??= loadConvert().then((mod) => {
        pendingStart = null;
        if (destroyed || mod === null) return;
        attachReal(mod).start();
      });
      return pendingStart;
    };

    const controller: ConvertController = {
      getSnapshot: () => (real !== null ? real.getSnapshot() : CLOSED_CONVERT_SNAPSHOT),
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      canStart: canStartNow,
      start: () => {
        void startLazy();
      },
      download: () => {
        real?.download();
      },
      apply: (text) => {
        real?.apply(text);
      },
      cancel: () => {
        real?.cancel();
      },
      dismiss: () => {
        real?.dismiss();
      },
      recognition: deps.client,
      destroy: () => {
        if (destroyed) return;
        destroyed = true;
        for (const off of preOffs.splice(0)) off();
        realUnsub?.();
        realUnsub = null;
        real?.destroy();
        real = null;
        listeners.clear();
      },
    };

    const unbind = bindConvert(ctx.engine, controller);
    const convert: Action = {
      id: 'selection.convertToText',
      title: t('selection.convertToText'),
      icon: 'sparkles',
      group: 'edit',
      enabled: () => controller.canStart(),
      run: () => startLazy(),
    };
    const offAction = ctx.actions.register(convert);
    return {
      destroy(): void {
        offAction();
        unbind();
        controller.destroy();
      },
    };
  };
}
