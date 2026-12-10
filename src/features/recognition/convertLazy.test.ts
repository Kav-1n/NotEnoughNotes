import { afterEach, describe, expect, it, vi } from 'vitest';
import { createActionRegistry, type ActionContext } from '@/engine/actions';
import type { Engine, EngineExtensionContext, SelectionSnapshot } from '@/engine/types';
import { TOOL } from '@/ink';
import type { LocalStore } from '@/storage';
import { makeStroke } from '@/test/ink/fixtures';
import type { ConvertDeps } from './convertBinding';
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
  const engine = {
    getSnapshot: () => ({ readOnly: false }),
    subscribe: () => () => undefined,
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
  return { actions, engine, ctx, deps };
}

describe('[T14l] lazy handwriting conversion', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.resetModules();
  });

  it('keeps convert unloaded until invoked, runs once when loaded, and recovers from failed load', async () => {
    let attempts = 0;
    const startSpy = vi.fn();
    vi.doMock('./convert', () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
      return {
        createConvertController: () => ({
          getSnapshot: () => ({
            phase: 'offer' as const,
            text: '',
            offline: false,
            box: null,
            session: 1,
          }),
          subscribe: () => () => undefined,
          canStart: () => false,
          start: startSpy,
          download: () => undefined,
          apply: () => undefined,
          cancel: () => undefined,
          dismiss: () => undefined,
          recognition: {} as ConvertDeps['client'],
          destroy: () => undefined,
        }),
      };
    });

    const [{ createConvertExtension }, { convertControllerOf }, { peekConvert }] =
      await Promise.all([
        import('./extension'),
        import('./convertBinding'),
        import('./convertLoader'),
      ]);

    const h = setup();
    const ext = createConvertExtension(h.deps)(h.ctx);
    expect(peekConvert()).toBeNull();
    expect(h.actions.get('selection.convertToText')?.enabled(TOOLBAR)).toBe(true);
    expect(convertControllerOf(h.engine)?.getSnapshot().phase).toBe('closed');

    // First invoke fails to load chunk: does not throw, stays closed, retries next time.
    await h.actions.invoke('selection.convertToText', TOOLBAR);
    expect(attempts).toBe(1);
    expect(peekConvert()).toBeNull();
    expect(startSpy).not.toHaveBeenCalled();

    // Second invoke succeeds and starts conversion once.
    await h.actions.invoke('selection.convertToText', TOOLBAR);
    expect(attempts).toBe(2);
    expect(peekConvert()).not.toBeNull();
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(convertControllerOf(h.engine)?.getSnapshot().phase).toBe('offer');

    ext.destroy();
  });
});
