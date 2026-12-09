import { describe, expect, it, vi } from 'vitest';
import { createActionRegistry, type ActionContext } from '@/engine/actions';
import type { Engine, EngineExtensionContext, SelectionSnapshot } from '@/engine/types';
import { TOOL } from '@/ink';
import type { LocalStore } from '@/storage';
import { makeStroke } from '@/test/ink/fixtures';
import { t } from '@/ui/strings';
import { convertControllerOf, type ConvertDeps } from './convert';
import { createConvertExtension } from './extension';
import type { RecognitionState } from './types';

const TOOLBAR: ActionContext = { screen: 'editor', source: 'toolbar' };

const SELECTION: SelectionSnapshot = {
  empty: false,
  pageId: 'p1',
  strokeIds: ['a'],
  itemIds: [],
  bounds: { x: 0, y: 0, w: 10, h: 10 },
  kinds: [],
  hasInk: true,
  hasPen: true,
  highlighterOnly: false,
  penWidth: null,
  inkColor: null,
  shape: null,
  phase: 'idle',
  preview: null,
  shapeDraft: null,
  filtersActive: false,
};

function setup() {
  const actions = createActionRegistry();
  let readOnly = false;
  const statusListeners = new Set<() => void>();
  const engine = {
    getSnapshot: () => ({ readOnly }),
    subscribe: (_topic: string, listener: () => void) => {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
  } as unknown as Engine;
  const stroke = makeStroke({ tool: TOOL.ballpoint, x: [0, 5, 10], y: [0, 8, 2] });
  const ctx = {
    engine,
    actions,
    selection: { get: () => SELECTION, set: vi.fn(), subscribe: () => () => undefined },
    hit: { stroke: () => stroke },
    pages: {
      page: () => null,
      edit: () => null,
      hold: () => ({ ready: Promise.resolve(null), release: vi.fn() }),
    },
    camera: { toClient: (_pageId: string, pt: { x: number; y: number }) => pt },
    prefs: { get: () => undefined },
    announce: vi.fn(),
  } as unknown as EngineExtensionContext;
  const state: RecognitionState = { kind: 'off', missing: false };
  const deps: ConvertDeps = {
    client: {
      state: () => state,
      subscribe: () => () => undefined,
      downloadBytes: 1,
      download: () => Promise.resolve(),
      cancel: vi.fn(),
      segment: () => Promise.resolve(null),
      recognizeLine: () => Promise.resolve(null),
      trackConvert: <T>(work: Promise<T>) => work,
    },
    store: {} as LocalStore,
    online: () => true,
  };
  return {
    actions,
    engine,
    ctx,
    deps,
    setReadOnly(value: boolean) {
      readOnly = value;
      for (const listener of [...statusListeners]) listener();
    },
  };
}

describe('createConvertExtension', () => {
  it('registers selection.convertToText for the selection bar and binds the controller', async () => {
    const h = setup();
    const extension = createConvertExtension(h.deps)(h.ctx);
    const action = h.actions.get('selection.convertToText');
    expect(action).toMatchObject({
      id: 'selection.convertToText',
      title: t('selection.convertToText'),
      icon: 'sparkles',
      group: 'edit',
    });
    expect(action?.enabled(TOOLBAR)).toBe(true);
    const controller = convertControllerOf(h.engine);
    expect(controller).not.toBeNull();
    expect(await h.actions.invoke('selection.convertToText', TOOLBAR)).toBe(true);
    expect(controller?.getSnapshot().phase).toBe('offer');
    expect(action?.enabled(TOOLBAR)).toBe(false);
    extension.destroy();
  });

  it('tells the registry when enabled flips', () => {
    const h = setup();
    const extension = createConvertExtension(h.deps)(h.ctx);
    const changed = vi.fn();
    const off = h.actions.subscribe(changed);
    h.setReadOnly(true);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(h.actions.get('selection.convertToText')?.enabled(TOOLBAR)).toBe(false);
    off();
    extension.destroy();
  });

  it('destroy unregisters the action and unbinds the controller', () => {
    const h = setup();
    const extension = createConvertExtension(h.deps)(h.ctx);
    extension.destroy();
    expect(h.actions.get('selection.convertToText')).toBeUndefined();
    expect(convertControllerOf(h.engine)).toBeNull();
  });
});
