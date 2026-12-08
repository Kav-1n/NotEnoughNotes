// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { INK_TOKENS } from '@/design/tokens';
import type { OverlayContext, ToolContext, ToolPointer } from '@/engine';
import { createEngine } from '@/engine';
import { createToolsExtension, getToolsRuntime } from '@/engine/tools';
import { notebookDocId, notebookOf, pageDocId } from '@/model';
import { createFakeClock } from '@/test/data';
import { createRecordingContext } from '@/test/recordingContext';
import { createTestServices } from '@/test/services';
import { t } from '@/ui/strings';
import { engineStrings } from '../engineStrings';
import { createEngineDeviceSettings } from '../deviceSettingsAdapter';
import {
  LASER_COLORS,
  LASER_CORE_RADIUS_PX,
  LASER_GLOW_RADIUS_PX,
  LASER_ID,
  LASER_REDUCED_MOTION_LINGER_MS,
  LASER_TRAIL_MS,
  createLaserTool,
} from './laserTool';

function makeReading(x: number, y: number, t: number) {
  return {
    x,
    y,
    t,
    pressure: 0.5,
    tiltX: 0,
    tiltY: 0,
    twist: 0,
    buttons: 1,
    pointerType: 'pen' as const,
  };
}

function makePointer(
  points: readonly { readonly x: number; readonly y: number; readonly t?: number }[],
  overrides: Partial<ToolPointer> = {},
): ToolPointer {
  const last = points[points.length - 1] ?? { x: 0, y: 0, t: 0 };
  const t = last.t ?? 0;
  return {
    pointerId: 1,
    pointerType: 'pen',
    pageId: 'pg1',
    at: { x: last.x, y: last.y },
    client: { x: last.x, y: last.y },
    samples: points.map((pt) => makeReading(pt.x, pt.y, pt.t ?? t)),
    predicted: [],
    t,
    buttons: 1,
    twistSeen: false,
    shiftKey: false,
    altKey: false,
    ...overrides,
  };
}

function createToolHarness(options: { readonly reducedMotion?: boolean } = {}) {
  const clock = createFakeClock(1000);
  const requestOverlay = vi.fn();
  const forbidden = {
    historyRun: vi.fn(),
    historyGroup: vi.fn(),
    strokeEndRun: vi.fn(),
    wetDraw: vi.fn(),
    wetClear: vi.fn(),
    invalidate: vi.fn(),
    hitStrokesAt: vi.fn(),
    selectionSet: vi.fn(),
    selectionClear: vi.fn(),
    pagesEdit: vi.fn(),
    settingsSetStyle: vi.fn(),
  };

  const ctx = {
    clock,
    camera: {
      reducedMotion: options.reducedMotion ?? false,
      zoom: () => 2,
    },
    overlay: {
      element: document.createElement('div'),
      request: requestOverlay,
    },
    history: {
      run: forbidden.historyRun,
      group: forbidden.historyGroup,
    },
    strokeEnd: { run: forbidden.strokeEndRun },
    wet: { draw: forbidden.wetDraw, clear: forbidden.wetClear },
    invalidate: forbidden.invalidate,
    hit: { strokesAt: forbidden.hitStrokesAt },
    selection: { set: forbidden.selectionSet, clear: forbidden.selectionClear },
    pages: { edit: forbidden.pagesEdit },
    settings: { setStyle: forbidden.settingsSetStyle },
    readOnly: () => false,
  } as unknown as ToolContext;

  const tool = createLaserTool(ctx);

  const render = (toOverlay?: OverlayContext['toOverlay'], zoom = 2) => {
    const rec = createRecordingContext();
    const overlayCtx: OverlayContext = {
      ctx: rec as unknown as CanvasRenderingContext2D,
      dpr: 2,
      zoom,
      toOverlay: toOverlay ?? ((_pageId, at) => ({ x: at.x, y: at.y })),
    };
    tool.renderOverlay?.(overlayCtx);
    return rec;
  };

  return { clock, requestOverlay, forbidden, tool, render };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('laserTool', () => {
  it('[APP-4] LASER_COLORS equals INK_TOKENS.laser exactly', () => {
    expect(LASER_COLORS).toEqual(INK_TOKENS.laser);
  });

  it('[APP-4] draws tapered trail + glow/core dot in CSS px, drops points after 900 ms, and stops requesting frames when idle', () => {
    const { clock, requestOverlay, forbidden, tool, render } = createToolHarness();

    expect(tool.overlayActive?.()).toBe(false);
    expect(tool.cursor()).toEqual({ css: 'crosshair' });

    tool.onPointerDown(makePointer([{ x: 10, y: 20, t: 0 }]));
    clock.advance(100);
    // Coalesced samples recorded; predicted samples ignored.
    tool.onPointerMove(
      makePointer(
        [
          { x: 30, y: 40, t: 100 },
          { x: 50, y: 60, t: 100 },
        ],
        { predicted: [makeReading(999, 999, 116)] },
      ),
    );
    clock.advance(100);
    tool.onPointerUp(makePointer([{ x: 70, y: 80, t: 200 }]));

    requestOverlay.mockClear();
    const recMid = render(undefined, 3.5);
    const arcsMid = recMid.calls('arc');
    const strokesMid = recMid.calls('stroke');
    const lineTosMid = recMid.calls('lineTo');

    // Glow + core dot drawn at CSS px radii independent of zoom (3.5).
    expect(arcsMid).toHaveLength(2);
    expect(arcsMid[0]?.args.slice(0, 3)).toEqual([70, 80, LASER_GLOW_RADIUS_PX]);
    expect(arcsMid[1]?.args.slice(0, 3)).toEqual([70, 80, LASER_CORE_RADIUS_PX]);
    // Uses INK_TOKENS.laser colors.
    const fillSets = recMid.log
      .filter((e) => e.kind === 'set' && e.prop === 'fillStyle')
      .map((e) => (e.kind === 'set' ? e.value : ''));
    expect(fillSets).toContain(INK_TOKENS.laser.glow);
    expect(fillSets).toContain(INK_TOKENS.laser.core);

    // Tapered trail drawn for coalesced points, never the predicted (999, 999).
    expect(strokesMid.length).toBeGreaterThanOrEqual(2);
    expect(lineTosMid.some((e) => e.args[0] === 999 || e.args[1] === 999)).toBe(false);
    // Still alive, so requests next frame.
    expect(requestOverlay).toHaveBeenCalledTimes(1);

    // Advance past LASER_TRAIL_MS (900 ms) from the last point: trail expires and frame requests stop.
    requestOverlay.mockClear();
    clock.advance(LASER_TRAIL_MS);
    expect(tool.overlayActive?.()).toBe(false);
    const recAfter = render();
    expect(recAfter.log).toHaveLength(0);
    expect(requestOverlay).not.toHaveBeenCalled();

    // Never touched any write / model / history / wet API.
    for (const spy of Object.values(forbidden)) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it('[APP-4] keeps dot visible while contact stays down past 900 ms and skips null toOverlay mappings', () => {
    const { clock, requestOverlay, tool, render } = createToolHarness();

    tool.onPointerDown(makePointer([{ x: 40, y: 50 }]));
    clock.advance(LASER_TRAIL_MS + 100);
    expect(tool.overlayActive?.()).toBe(true);

    requestOverlay.mockClear();
    const rec = render();
    const arcs = rec.calls('arc');
    expect(arcs).toHaveLength(2);
    // Trail is empty while stationary, so idle rAF stops even while dot stays on canvas.
    expect(requestOverlay).not.toHaveBeenCalled();

    // Skipping null toOverlay throws nothing and draws nothing.
    const recNull = render(() => null);
    expect(recNull.calls('arc')).toHaveLength(0);
  });

  it('[APP-4] clears immediately on onPointerCancel and deactivate', () => {
    const { tool, render } = createToolHarness();

    tool.onPointerDown(makePointer([{ x: 10, y: 10 }]));
    tool.onPointerMove(makePointer([{ x: 30, y: 30 }]));
    expect(tool.overlayActive?.()).toBe(true);

    tool.onPointerCancel(makePointer([{ x: 30, y: 30 }]), 'system');
    expect(tool.overlayActive?.()).toBe(false);
    expect(render().log).toHaveLength(0);

    tool.onPointerDown(makePointer([{ x: 10, y: 10 }]));
    expect(tool.overlayActive?.()).toBe(true);

    tool.deactivate();
    expect(tool.overlayActive?.()).toBe(false);
    expect(render().log).toHaveLength(0);
  });

  it('[APP-4] hover draws dot without trail, hides system cursor while hovering, and clears on null', () => {
    const { requestOverlay, tool, render } = createToolHarness();

    tool.onHover?.(makePointer([{ x: 120, y: 80 }], { buttons: 0 }));
    expect(tool.overlayActive?.()).toBe(true);
    expect(tool.cursor()).toEqual({ css: 'none' });

    requestOverlay.mockClear();
    const rec = render();
    expect(rec.calls('arc')).toHaveLength(2);
    expect(rec.calls('stroke')).toHaveLength(0);
    expect(requestOverlay).not.toHaveBeenCalled();

    tool.onHover?.(null);
    expect(tool.overlayActive?.()).toBe(false);
    expect(tool.cursor()).toEqual({ css: 'crosshair' });

    // Ruling 10: hover dot draws at hoverPoint while a post-lift trail fades behind it.
    tool.onPointerDown(makePointer([{ x: 10, y: 10, t: 0 }]));
    tool.onPointerMove(makePointer([{ x: 40, y: 40, t: 20 }]));
    tool.onPointerUp(makePointer([{ x: 60, y: 60, t: 40 }]));
    tool.onHover?.(makePointer([{ x: 200, y: 210, t: 50 }], { buttons: 0 }));
    const recHoverTrail = render();
    const arcsHoverTrail = recHoverTrail.calls('arc');
    expect(arcsHoverTrail).toHaveLength(2);
    expect(arcsHoverTrail[0]?.args.slice(0, 2)).toEqual([200, 210]);
    expect(recHoverTrail.calls('stroke').length).toBeGreaterThanOrEqual(2);
  });

  it('[APP-4] reduced motion draws dot only (no trail) and clears 400 ms after lift', () => {
    const { clock, requestOverlay, tool, render } = createToolHarness({ reducedMotion: true });

    tool.onPointerDown(makePointer([{ x: 10, y: 10 }]));
    clock.advance(50);
    tool.onPointerMove(makePointer([{ x: 60, y: 60 }]));
    clock.advance(50);
    tool.onPointerUp(makePointer([{ x: 100, y: 100 }]));

    requestOverlay.mockClear();
    const recBefore = render();
    expect(recBefore.calls('stroke')).toHaveLength(0);
    expect(recBefore.calls('arc')).toHaveLength(2);
    expect(requestOverlay).not.toHaveBeenCalled();

    // Still visible at 399 ms after lift.
    clock.advance(LASER_REDUCED_MOTION_LINGER_MS - 1);
    expect(tool.overlayActive?.()).toBe(true);

    // Cleared at 400 ms after lift, requesting one final flush to wipe the canvas.
    clock.advance(1);
    expect(requestOverlay).toHaveBeenCalledTimes(1);
    expect(tool.overlayActive?.()).toBe(false);
    expect(render().log).toHaveLength(0);
  });

  it('[APP-4] mounted test engine: laser session leaves Yjs state vectors, history, localEditCount, and device.toolsState unchanged', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      createRecordingContext() as unknown as CanvasRenderingContext2D,
    );
    const handle = await createTestServices();
    const nbId = notebookDocId('nb-laser');
    const pgId = pageDocId('pg-laser');
    const nbDoc = await handle.services.docStore.open(nbId);
    notebookOf(nbDoc, handle.services.model).pages.create({ id: 'pg-laser' }, 'local');
    const pgDoc = await handle.services.docStore.open(pgId);

    handle.services.tools.register(LASER_ID, createLaserTool);
    handle.services.extensions.register('b3.tools', createToolsExtension);

    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1000, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 800, configurable: true });
    document.body.appendChild(container);

    const engine = createEngine({
      notebookId: 'nb-laser',
      container,
      docs: handle.services.docStore,
      model: handle.services.model,
      prefs: handle.services.prefs.accessor,
      device: createEngineDeviceSettings(handle.services.device),
      bridge: handle.services.bridge,
      scheduler: handle.services.scheduler,
      ids: handle.services.ids,
      hlc: handle.services.hlc,
      clock: handle.services.clock,
      strings: engineStrings(t),
      tools: handle.services.tools,
      backgrounds: handle.services.backgrounds,
      items: handle.services.items,
      actions: handle.services.actions,
      strokeFilters: handle.services.strokeFilters,
      extensions: handle.services.extensions,
      announce: () => undefined,
    });

    try {
      await engine.mount();

      const readStateVector = (doc: {
        readonly store: {
          readonly clients: Map<
            number,
            readonly { readonly id: { readonly clock: number }; readonly length: number }[]
          >;
        };
      }): Record<number, number> => {
        const sv: Record<number, number> = {};
        for (const [clientId, structs] of doc.store.clients.entries()) {
          const last = structs[structs.length - 1];
          sv[clientId] = last ? last.id.clock + last.length : 0;
        }
        return sv;
      };

      const nbSvBefore = readStateVector(nbDoc);
      const pgSvBefore = readStateVector(pgDoc);
      const nbUpdateSpy = vi.fn();
      const pgUpdateSpy = vi.fn();
      nbDoc.on('update', nbUpdateSpy);
      pgDoc.on('update', pgUpdateSpy);
      const statusBefore = engine.getSnapshot('status');
      const historyBefore = engine.getSnapshot('history');
      const toolsStateBefore = handle.services.device.get('tools.state');

      // Select laser and dispatch a pointer drag on the canvas.
      const rt = getToolsRuntime(handle.services.actions);
      expect(rt?.selectTool(LASER_ID)).toBe(true);
      expect(engine.getSnapshot('tool').activeId).toBe(LASER_ID);
      const overlayEl = container.querySelector('.overlay') ?? container;
      overlayEl.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          pointerId: 7,
          pointerType: 'pen',
          clientX: 200,
          clientY: 200,
          buttons: 1,
        }),
      );
      overlayEl.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          pointerId: 7,
          pointerType: 'pen',
          clientX: 300,
          clientY: 250,
          buttons: 1,
        }),
      );
      overlayEl.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          pointerId: 7,
          pointerType: 'pen',
          clientX: 350,
          clientY: 260,
          buttons: 0,
        }),
      );

      // Ruling 5: flush debounced tools.state persistence before checking device store.
      rt?.settings.flush();
      expect(readStateVector(nbDoc)).toEqual(nbSvBefore);
      expect(readStateVector(pgDoc)).toEqual(pgSvBefore);
      expect(nbUpdateSpy).not.toHaveBeenCalled();
      expect(pgUpdateSpy).not.toHaveBeenCalled();
      expect(engine.getSnapshot('status').localEditCount).toBe(statusBefore.localEditCount);
      expect(engine.getSnapshot('history')).toEqual(historyBefore);
      expect(handle.services.device.get('tools.state')).toEqual(toolsStateBefore);
    } finally {
      await engine.destroy();
      handle.services.docStore.release(pgId);
      handle.services.docStore.release(nbId);
      await handle.dispose();
    }
  });
});
