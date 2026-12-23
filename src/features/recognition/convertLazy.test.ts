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

function setup(status = { readOnly: false }, selection = SELECTION) {
  const actions = createActionRegistry();
  const engine = {
    getSnapshot: () => status,
    subscribe: () => () => undefined,
  } as unknown as Engine;
  const stroke = makeStroke({ tool: TOOL.ballpoint, x: [0, 5, 10], y: [0, 8, 2] });
  const ctx = {
    engine,
    actions,
    selection: { get: () => selection, set: vi.fn(), subscribe: () => () => undefined },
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
    vi.doUnmock('./convert');
    vi.resetModules();
  });

  it('matches the real controller across selection phases and read-only changes before attachment', async () => {
    const { createConvertExtension } = await import('./extension');
    const { createConvertController } = await import('./convert');
    const { convertControllerOf } = await import('./convertBinding');
    const selection = { ...SELECTION };
    const status = { readOnly: false };
    const h = setup(status, selection);
    const ext = createConvertExtension(h.deps)(h.ctx);
    const real = createConvertController(
      { ...h.ctx, readOnly: () => status.readOnly, subscribeStatus: () => () => undefined },
      h.deps,
      vi.fn(),
    );
    for (const readOnly of [false, true]) {
      status.readOnly = readOnly;
      for (const phase of ['idle', 'lasso', 'transform', 'shape', 'moveHere'] as const) {
        selection.phase = phase;
        expect(convertControllerOf(h.engine)?.canStart()).toBe(real.canStart());
        expect(h.actions.get('selection.convertToText')?.enabled(TOOLBAR)).toBe(real.canStart());
      }
    }
    real.destroy();
    ext.destroy();
  });

  it('starts synchronously when already warm', async () => {
    const { createConvertExtension } = await import('./extension');
    const { loadConvert } = await import('./convertLoader');
    const { convertControllerOf } = await import('./convertBinding');
    await loadConvert();
    const h = setup();
    const ext = createConvertExtension(h.deps)(h.ctx);
    const controller = convertControllerOf(h.engine);
    controller?.start();
    expect(controller?.getSnapshot().phase).toBe('offer');
    ext.destroy();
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

    // Both taps arrive before the retry's dynamic import can resolve.
    const first = h.actions.invoke('selection.convertToText', TOOLBAR);
    const second = h.actions.invoke('selection.convertToText', TOOLBAR);
    expect(startSpy).not.toHaveBeenCalled();
    await Promise.all([first, second]);
    expect(attempts).toBe(2);
    expect(peekConvert()).not.toBeNull();
    expect(startSpy).toHaveBeenCalledTimes(1);
    expect(convertControllerOf(h.engine)?.getSnapshot().phase).toBe('offer');

    ext.destroy();
  });

  it('starts nothing when closed while the conversion code is still loading', async () => {
    let resolveLoad!: (mod: unknown) => void;
    vi.doMock(
      './convert',
      () =>
        new Promise<unknown>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const createConvertController = vi.fn();

    const [{ createConvertExtension }, { loadConvert }] = await Promise.all([
      import('./extension'),
      import('./convertLoader'),
    ]);
    const h = setup();
    const ext = createConvertExtension(h.deps)(h.ctx);
    const started = h.actions.invoke('selection.convertToText', TOOLBAR);
    await vi.waitFor(() => {
      expect(resolveLoad).toBeDefined();
    });

    ext.destroy();
    resolveLoad({ createConvertController });
    await loadConvert();
    await started;

    expect(createConvertController).not.toHaveBeenCalled();
  });
});
