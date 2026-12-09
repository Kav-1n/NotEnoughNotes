// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  Engine,
  EngineExtensionContext,
  EngineSnapshots,
  EngineTopic,
  GestureEvent,
} from '@/engine';
import { createEngine } from '@/engine/core/engine';
import { selectionExtension } from '@/engine/selection';
import {
  BALLPOINT_ID,
  createBallpoint,
  createEraser,
  createShapeTool,
  createToolsExtension,
  ERASER_ID,
  SHAPE_ID,
} from '@/engine/tools';
import { encodeStroke, INK_ALGORITHM_VERSION, SHAPE_KIND, TOOL } from '@/ink';
import { notebookDocId, pageDocId, pageOf, SEED_ORIGIN } from '@/model';
import { WELCOME_NOTEBOOK_ID } from '@/model/seed';
import { createRecordingContext } from '@/test/recordingContext';
import { createTestServices } from '@/test/services';
import { t } from '@/ui/strings';
import '@/ui/strings/registerEditor';
import { createEngineDeviceSettings } from '../editor/deviceSettingsAdapter';
import { engineStrings } from '../editor/engineStrings';
import { ServicesProvider } from '../services';
import {
  getOnboardingEngineContext,
  registerOnboardingEngineContext,
  unregisterOnboardingEngineContext,
} from './engineBridge';
import { populateWelcomeNotebook } from './welcomeContent';
import { WELCOME_LAYOUT, WELCOME_PAGE_IDS } from './welcomeLayout';
import { WelcomeOverlay } from './WelcomeOverlay';

function dispatchTouchEvent(
  target: EventTarget,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  pointerId: number,
  clientX: number,
  clientY: number,
): void {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(ev, {
    pointerType: { value: 'touch' },
    pointerId: { value: pointerId },
    clientX: { value: clientX },
    clientY: { value: clientY },
  });
  target.dispatchEvent(ev);
}

interface FakeEngineHandle {
  readonly engine: Engine;
  readonly extCtx: EngineExtensionContext;
  setTool(toolId: string): void;
  setZoom(zoom: number): void;
  addStrokeToPage1(strokeId: string, bytes: Uint8Array, inEx1Zone: boolean): void;
  moveExistingStrokeIntoEx1Zone(strokeId: string): void;
  setPageAtResult(result: { pageId: string; at: { x: number; y: number } } | null): void;
  emitGesture(event: GestureEvent): void;
  emitHistory(): void;
}

function createFakeEngineWithCtx(): FakeEngineHandle {
  const listeners = new Map<EngineTopic, Set<() => void>>();
  let zoom = 1;
  let activeToolId = 'ballpoint';
  let gestureSeq = 0;
  let lastGesture: GestureEvent | null = null;
  let pageAtResult: { pageId: string; at: { x: number; y: number } } | null = null;

  const p1Strokes = new Map<string, Uint8Array>();
  const ex1ZoneStrokes = new Set<string>();
  // Pre-existing seed stroke on page 1 (must never trigger ex1)
  p1Strokes.set(
    'p1-seed-squiggle',
    encodeStroke({
      tool: TOOL.ballpoint,
      style: { color: '#9373D1FF', width: 2, stabiliser: 0, dashed: false, nibAngle: 0 },
      algorithmVersion: INK_ALGORITHM_VERSION,
      createdAt: { ms: 1, counter: 0 },
      pressureMode: 'none',
      samples: {
        x: new Float64Array([100, 140]),
        y: new Float64Array([520, 520]),
        t: new Float64Array([0, 10]),
      },
    }),
  );

  const emitTopic = (topic: EngineTopic): void => {
    for (const cb of [...(listeners.get(topic) ?? [])]) {
      cb();
    }
  };

  const engine = {
    mount: () => Promise.resolve(),
    destroy: () => Promise.resolve(),
    history: {} as Engine['history'],
    subscribe(topic: EngineTopic, cb: () => void) {
      let set = listeners.get(topic);
      if (!set) {
        set = new Set();
        listeners.set(topic, set);
      }
      set.add(cb);
      return () => {
        set.delete(cb);
      };
    },
    getSnapshot<K extends EngineTopic>(topic: K): EngineSnapshots[K] {
      if (topic === 'history') {
        return {
          canUndo: p1Strokes.size > 1,
          canRedo: false,
          undoLabel: null,
          redoLabel: null,
        } as unknown as EngineSnapshots[K];
      }
      if (topic === 'viewport') {
        return { zoom, fitWidth: true, topPt: 0 } as unknown as EngineSnapshots[K];
      }
      if (topic === 'tool') {
        return { activeId: activeToolId } as unknown as EngineSnapshots[K];
      }
      if (topic === 'gesture') {
        return { seq: gestureSeq, last: lastGesture } as unknown as EngineSnapshots[K];
      }
      return {} as unknown as EngineSnapshots[K];
    },
  } as Engine;

  const p1Accessor = {
    strokeIds: () => [...p1Strokes.keys()],
    stroke: (id: string) => p1Strokes.get(id) ?? null,
  };

  const extCtx = {
    engine,
    camera: {
      zoom: () => zoom,
    },
    pages: {
      list: () => [
        { id: WELCOME_PAGE_IDS[0] },
        { id: WELCOME_PAGE_IDS[1] },
        { id: WELCOME_PAGE_IDS[2] },
      ],
      page: (id: string) => (id === WELCOME_PAGE_IDS[0] ? p1Accessor : null),
      pageAt: () => pageAtResult,
    },
    hit: {
      strokesInRect: (pageId: string) =>
        pageId === WELCOME_PAGE_IDS[0] ? [...ex1ZoneStrokes] : [],
    },
  } as unknown as EngineExtensionContext;

  registerOnboardingEngineContext(extCtx);

  return {
    engine,
    extCtx,
    setTool(toolId) {
      activeToolId = toolId;
      emitTopic('tool');
    },
    setZoom(next) {
      zoom = next;
      emitTopic('viewport');
    },
    addStrokeToPage1(strokeId, bytes, inEx1Zone) {
      p1Strokes.set(strokeId, bytes);
      if (inEx1Zone) ex1ZoneStrokes.add(strokeId);
      emitTopic('history');
    },
    moveExistingStrokeIntoEx1Zone(strokeId) {
      ex1ZoneStrokes.add(strokeId);
      emitTopic('history');
    },
    setPageAtResult(result) {
      pageAtResult = result;
    },
    emitGesture(event) {
      gestureSeq += 1;
      lastGesture = event;
      emitTopic('gesture');
    },
    emitHistory() {
      emitTopic('history');
    },
  };
}

describe('[ONB-1] WelcomeOverlay detectors, pinch rules, parity buttons, and panel collapse', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('renders nothing for non-Welcome notebooks or when onboarding.completed is already true', async () => {
    const handle = await createTestServices();
    const fake = createFakeEngineWithCtx();
    try {
      const r1 = render(
        <ServicesProvider services={handle.services as never}>
          <WelcomeOverlay
            engine={fake.engine}
            notebookId="regular-nb-1"
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );
      expect(r1.container.firstChild).toBeNull();
      r1.unmount();

      await handle.services.device.set('onboarding.completed', true);
      const r2 = render(
        <ServicesProvider services={handle.services as never}>
          <WelcomeOverlay
            engine={fake.engine}
            notebookId={WELCOME_NOTEBOOK_ID}
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );
      expect(r2.container.firstChild).toBeNull();
    } finally {
      unregisterOnboardingEngineContext(fake.engine);
      await handle.dispose();
    }
  });

  it('Ruling 12: ex1 ignores lasso moves, toolbar shapes, and toolbar pen taps; finger completes without pressure; pen sets pressureSeen', async () => {
    const handle = await createTestServices();
    const fake = createFakeEngineWithCtx();
    try {
      render(
        <ServicesProvider services={handle.services as never}>
          <WelcomeOverlay
            engine={fake.engine}
            notebookId={WELCOME_NOTEBOOK_ID}
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );

      fireEvent.click(screen.getByTestId('welcome-progress-pill'));

      // 1. Pen tap on toolbar (pointerdown on window) does not complete ex1
      act(() => {
        const ev = new Event('pointerdown', { bubbles: true });
        Object.defineProperties(ev, { pointerType: { value: 'pen' }, pressure: { value: 0.6 } });
        window.dispatchEvent(ev);
      });
      expect(screen.getByTestId('welcome-ex-ex1').getAttribute('data-done')).toBe('false');

      // 2. Lasso move of an existing stroke into ex1Zone does not complete ex1
      act(() => {
        fake.setTool('lasso');
        fake.moveExistingStrokeIntoEx1Zone('p1-seed-squiggle');
      });
      expect(screen.getByTestId('welcome-ex-ex1').getAttribute('data-done')).toBe('false');

      // 3. Toolbar shape stroke (shape fit set) in ex1Zone does not complete ex1
      const shapeBytes = encodeStroke({
        tool: TOOL.ballpoint,
        style: { color: '#191820FF', width: 2, stabiliser: 0, dashed: false, nibAngle: 0 },
        algorithmVersion: INK_ALGORITHM_VERSION,
        createdAt: { ms: 2, counter: 0 },
        shape: { kind: SHAPE_KIND.rectangle, params: [200, 300, 80, 50, 0] },
        pressureMode: 'none',
        samples: {
          x: new Float64Array([160, 240]),
          y: new Float64Array([275, 325]),
          t: new Float64Array([0, 20]),
        },
      });
      act(() => {
        fake.setTool('shape');
        fake.addStrokeToPage1('shape-1', shapeBytes, true);
      });
      expect(screen.getByTestId('welcome-ex-ex1').getAttribute('data-done')).toBe('false');

      // 4. Finger stroke (pressureMode: 'none') completes ex1 with pressureSeen false
      const fingerBytes = encodeStroke({
        tool: TOOL.ballpoint,
        style: { color: '#191820FF', width: 2, stabiliser: 0, dashed: false, nibAngle: 0 },
        algorithmVersion: INK_ALGORITHM_VERSION,
        createdAt: { ms: 3, counter: 0 },
        pressureMode: 'none',
        samples: {
          x: new Float64Array([120, 180]),
          y: new Float64Array([300, 310]),
          t: new Float64Array([0, 30]),
        },
      });
      act(() => {
        fake.setTool('ballpoint');
        fake.addStrokeToPage1('finger-1', fingerBytes, true);
      });
      expect(screen.getByTestId('welcome-ex-ex1').getAttribute('data-done')).toBe('true');
      expect(screen.queryByText(/pressure/i)).toBeNull();
    } finally {
      unregisterOnboardingEngineContext(fake.engine);
      await handle.dispose();
    }

    // 5. Fresh mount: pen stroke with measured pressure sets pressureSeen true
    cleanup();
    const handle2 = await createTestServices();
    const fake2 = createFakeEngineWithCtx();
    try {
      render(
        <ServicesProvider services={handle2.services as never}>
          <WelcomeOverlay
            engine={fake2.engine}
            notebookId={WELCOME_NOTEBOOK_ID}
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );
      fireEvent.click(screen.getByTestId('welcome-progress-pill'));
      const penBytes = encodeStroke({
        tool: TOOL.ballpoint,
        style: { color: '#191820FF', width: 2, stabiliser: 0, dashed: false, nibAngle: 0 },
        algorithmVersion: INK_ALGORITHM_VERSION,
        createdAt: { ms: 4, counter: 0 },
        pressureMode: 'measured',
        samples: {
          x: new Float64Array([120, 180]),
          y: new Float64Array([300, 310]),
          t: new Float64Array([0, 30]),
          pressure: new Float64Array([0.5, 0.7]),
        },
      });
      act(() => {
        fake2.setTool('ballpoint');
        fake2.addStrokeToPage1('pen-1', penBytes, true);
      });
      expect(screen.getByTestId('welcome-ex-ex1').getAttribute('data-done')).toBe('true');
      expect(screen.getByText(/pressure/i)).toBeTruthy();
    } finally {
      unregisterOnboardingEngineContext(fake2.engine);
      await handle2.dispose();
    }
  });

  it('Ruling 4: ex5 ignores rotation/resize re-fit, Cmd+0, zoom-out, and pinch outside ex5Zone; completes on >=1.25x pinch inside page 3 ex5Zone', async () => {
    const handle = await createTestServices();
    const fake = createFakeEngineWithCtx();
    const host = document.createElement('div');
    document.body.appendChild(host);
    try {
      render(
        <ServicesProvider services={handle.services as never}>
          <WelcomeOverlay
            engine={fake.engine}
            notebookId={WELCOME_NOTEBOOK_ID}
            widthClass="expanded"
            hand="right"
            canvasHost={host}
          />
        </ServicesProvider>,
      );

      fireEvent.click(screen.getByTestId('welcome-progress-pill'));

      // Rotation / resize re-fit (no touches) never counts
      act(() => {
        fake.setZoom(1.6);
      });
      expect(screen.getByTestId('welcome-ex-ex5').getAttribute('data-done')).toBe('false');

      // Cmd+0 fitWidth (no touches) never counts
      act(() => {
        fake.setZoom(1.0);
      });
      expect(screen.getByTestId('welcome-ex-ex5').getAttribute('data-done')).toBe('false');

      // Pinch outside ex5Zone (e.g. on page 1) never counts
      fake.setPageAtResult({
        pageId: WELCOME_PAGE_IDS[0],
        at: { x: WELCOME_LAYOUT.ex5Zone.x + 50, y: WELCOME_LAYOUT.ex5Zone.y + 50 },
      });
      act(() => {
        dispatchTouchEvent(host, 'pointerdown', 1, 200, 200);
        dispatchTouchEvent(host, 'pointerdown', 2, 260, 200);
        fake.setZoom(1.5);
        dispatchTouchEvent(host, 'pointerup', 1, 180, 200);
        dispatchTouchEvent(host, 'pointerup', 2, 280, 200);
      });
      expect(handle.services.device.get('onboarding.progress')).not.toContain('ex5');

      // Zooming out inside ex5Zone never counts
      fake.setZoom(1.5);
      fake.setPageAtResult({
        pageId: WELCOME_PAGE_IDS[2],
        at: { x: WELCOME_LAYOUT.ex5Zone.x + 100, y: WELCOME_LAYOUT.ex5Zone.y + 100 },
      });
      act(() => {
        dispatchTouchEvent(host, 'pointerdown', 3, 200, 200);
        dispatchTouchEvent(host, 'pointerdown', 4, 260, 200);
        fake.setZoom(0.9);
        dispatchTouchEvent(host, 'pointerup', 3, 220, 200);
        dispatchTouchEvent(host, 'pointerup', 4, 240, 200);
      });
      expect(handle.services.device.get('onboarding.progress')).not.toContain('ex5');

      // Two-finger pinch inside page 3 ex5Zone raising zoom >= 1.25x before lift completes ex5
      fake.setZoom(1.0);
      act(() => {
        dispatchTouchEvent(host, 'pointerdown', 5, 200, 200);
        dispatchTouchEvent(host, 'pointerdown', 6, 260, 200);
        fake.setZoom(1.3);
        dispatchTouchEvent(host, 'pointerup', 5, 160, 200);
        dispatchTouchEvent(host, 'pointerup', 6, 300, 200);
      });
      expect(handle.services.device.get('onboarding.progress')).toContain('ex5');
      fireEvent.click(screen.getByTestId('welcome-progress-pill'));
      expect(screen.getByTestId('welcome-ex-ex5').getAttribute('data-done')).toBe('true');
    } finally {
      unregisterOnboardingEngineContext(fake.engine);
      await handle.dispose();
    }
  });

  it('Ruling 5: parity buttons use the real registry and engine extensions (order ex3 -> ex2 -> ex4 -> ex5 completes 4 of 5)', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      createRecordingContext() as unknown as CanvasRenderingContext2D,
    );
    const handle = await createTestServices();
    const nbDocId = notebookDocId(WELCOME_NOTEBOOK_ID);
    const [nbDoc, p1Doc, p2DocSeed, p3Doc] = await Promise.all([
      handle.services.docStore.open(nbDocId),
      handle.services.docStore.open(pageDocId(WELCOME_PAGE_IDS[0])),
      handle.services.docStore.open(pageDocId(WELCOME_PAGE_IDS[1])),
      handle.services.docStore.open(pageDocId(WELCOME_PAGE_IDS[2])),
    ]);
    const docMap = new Map([
      ['lib', handle.services.library.doc],
      [nbDocId, nbDoc],
      [pageDocId(WELCOME_PAGE_IDS[0]), p1Doc],
      [pageDocId(WELCOME_PAGE_IDS[1]), p2DocSeed],
      [pageDocId(WELCOME_PAGE_IDS[2]), p3Doc],
    ]);
    populateWelcomeNotebook({
      notebookId: WELCOME_NOTEBOOK_ID,
      pageIds: WELCOME_PAGE_IDS,
      model: handle.services.model,
      origin: SEED_ORIGIN,
      openDoc: (id) => {
        const d = docMap.get(id);
        if (!d) throw new Error(`missing doc ${id}`);
        return d;
      },
    });

    handle.services.tools.register(BALLPOINT_ID, createBallpoint);
    handle.services.tools.register(ERASER_ID, createEraser);
    handle.services.tools.register(SHAPE_ID, createShapeTool);
    handle.services.extensions.register('b3.tools', createToolsExtension);
    handle.services.extensions.register('b3s.selection', selectionExtension);
    handle.services.extensions.register('b13.onboarding', (ctx) => {
      registerOnboardingEngineContext(ctx);
      return {
        destroy: () => {
          unregisterOnboardingEngineContext(ctx.engine);
        },
      };
    });

    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1000, configurable: true });
    Object.defineProperty(container, 'clientHeight', { value: 800, configurable: true });
    container.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      right: 1000,
      bottom: 800,
      width: 1000,
      height: 800,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    document.body.appendChild(container);

    const engine = createEngine({
      notebookId: WELCOME_NOTEBOOK_ID,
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

    const navigate = vi.fn();

    try {
      await engine.mount();

      render(
        <ServicesProvider services={handle.services as never}>
          <WelcomeOverlay
            engine={engine}
            notebookId={WELCOME_NOTEBOOK_ID}
            widthClass="expanded"
            hand="left"
            router={{ navigate }}
          />
        </ServicesProvider>,
      );

      // Nit 23: aria-controls is absent while collapsed
      const pill = screen.getByTestId('welcome-progress-pill');
      expect(pill.getAttribute('aria-controls')).toBeNull();

      fireEvent.click(pill);
      expect(pill.getAttribute('aria-controls')).toBe('welcome-exercises-panel');

      // 1. ex3 deletes the seeded typo strokes on page 2 as one undoable step
      const p2Doc = await handle.services.docStore.open(pageDocId(WELCOME_PAGE_IDS[1]));
      const p2 = pageOf(p2Doc, handle.services.model);
      const typoPrefix = `${WELCOME_PAGE_IDS[1]}-ex3-typo-`;
      expect(p2.strokeIds().filter((id) => id.startsWith(typoPrefix)).length).toBeGreaterThan(0);

      await act(async () => {
        fireEvent.click(screen.getByTestId('welcome-parity-ex3'));
        await Promise.resolve();
      });
      expect(p2.strokeIds().filter((id) => id.startsWith(typoPrefix)).length).toBe(0);
      expect(screen.getByTestId('welcome-ex-ex3').getAttribute('data-done')).toBe('true');

      // 2. ex2 invokes real history.undo, restoring the typo while ex3 stays done
      await act(async () => {
        fireEvent.click(screen.getByTestId('welcome-parity-ex2'));
        await Promise.resolve();
      });
      expect(p2.strokeIds().filter((id) => id.startsWith(typoPrefix)).length).toBeGreaterThan(0);
      expect(screen.getByTestId('welcome-ex-ex2').getAttribute('data-done')).toBe('true');
      expect(screen.getByTestId('welcome-ex-ex3').getAttribute('data-done')).toBe('true');

      // 3. ex4 invokes real tool.select:shape (not 'shapes')
      await act(async () => {
        fireEvent.click(screen.getByTestId('welcome-parity-ex4'));
        await Promise.resolve();
      });
      expect(engine.getSnapshot('tool').activeId).toBe('shape');
      expect(screen.getByTestId('welcome-ex-ex4').getAttribute('data-done')).toBe('true');

      // 4. ex5 invokes real view.zoomIn and raises zoom
      const ext = getOnboardingEngineContext(engine);
      expect(ext).toBeDefined();
      const zoomBefore = ext?.camera.zoom() ?? 1;
      await act(async () => {
        fireEvent.click(screen.getByTestId('welcome-parity-ex5'));
        await Promise.resolve();
      });
      expect(ext?.camera.zoom() ?? 1).toBeGreaterThan(zoomBefore);
      expect(screen.getByTestId('welcome-ex-ex5').getAttribute('data-done')).toBe('true');

      expect(screen.getByTestId('welcome-progress-pill').textContent).toContain('4 of 5 done');

      // Ruling 2: Escape collapses panel and focuses pill
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId('welcome-exercises-panel')).toBeNull();
      expect(document.activeElement).toBe(pill);

      // Ruling 2: outside pointerdown collapses open panel
      fireEvent.click(pill);
      expect(screen.getByTestId('welcome-exercises-panel')).toBeTruthy();
      act(() => {
        const down = new Event('pointerdown', { bubbles: true });
        container.dispatchEvent(down);
      });
      expect(screen.queryByTestId('welcome-exercises-panel')).toBeNull();

      // Ruling 11: Skip navigates through router and persists onboarding.completed
      await act(async () => {
        fireEvent.click(screen.getByTestId('welcome-skip-cta'));
        await Promise.resolve();
      });
      expect(handle.services.device.get('onboarding.completed')).toBe(true);
      expect(navigate).toHaveBeenCalledWith({ kind: 'library' });

      handle.services.docStore.release(pageDocId(WELCOME_PAGE_IDS[1]));
    } finally {
      await engine.destroy();
      await handle.dispose();
    }
  });

  it('HF3 copy round: the Exercise 4 card shows the approved title and hint', async () => {
    const approvedTitle = 'Draw a big circle and pause briefly';
    const approvedHint =
      'Hold your tip still for half a second to snap clean lines, rectangles, and circles drawn bigger than your writing — or use the Shapes tool.';
    expect(t('onboarding.ex4Title')).toBe(approvedTitle);
    expect(t('onboarding.ex4Hint')).toBe(approvedHint);

    const handle = await createTestServices();
    const fake = createFakeEngineWithCtx();
    try {
      render(
        <ServicesProvider services={handle.services as never}>
          <WelcomeOverlay
            engine={fake.engine}
            notebookId={WELCOME_NOTEBOOK_ID}
            widthClass="expanded"
            hand="right"
          />
        </ServicesProvider>,
      );

      fireEvent.click(screen.getByTestId('welcome-progress-pill'));
      const row = screen.getByTestId('welcome-ex-ex4');
      expect(within(row).getByText(approvedTitle)).toBeTruthy();
      expect(within(row).getByText(approvedHint)).toBeTruthy();
      expect(row.textContent).not.toContain('rough circle');
    } finally {
      unregisterOnboardingEngineContext(fake.engine);
      await handle.dispose();
    }
  });
});
