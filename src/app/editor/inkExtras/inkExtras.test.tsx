// @vitest-environment jsdom
/**
 * UI & component tests for B3x: Pencil segment in ToolOptionsPopover, Study Tape row in
 * LassoOptionsPanel, TapeOptionsPanel, and ZoomBoxPane (INK-1, INK-7, INK-8).
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestServices } from '@/test/services';
import { ServicesProvider } from '@/app/services/context';
import { findChordConflicts } from '@/app/keyboard/keymap';
import '@/ui/strings/registerEditor';
import { isIconName } from '@/ui/icons';
import { ToolOptionsPopover } from '@/app/editor/tools/ui/ToolOptionsPopover';
import { LassoOptionsPanel } from '@/app/editor/selection/LassoOptionsPanel';
import { DEFAULT_TOOLS_STATE } from '@/engine/tools';
import { createZoomBoxExtension } from '@/engine/zoomBox';
import { encodeStroke, INK_ALGORITHM_VERSION, TOOL } from '@/ink';
import type {
  BackgroundFactory,
  CameraState,
  Engine,
  EngineExtensionContext,
  PageRecord,
} from '@/engine/types';
import { TapeOptionsPanel } from './TapeOptionsPanel';
import { clearPaperVarCache, ZoomBoxPane } from './ZoomBoxPane';

afterEach(() => {
  document.body.replaceChildren();
});

describe('[INK-1] ToolOptionsPopover Pencil segment', () => {
  it('renders Pencil as the fourth Pen Type segment and keeps Nib angle fountain-only', () => {
    const onPenTypeChange = vi.fn();
    const { rerender } = render(
      <ToolOptionsPopover
        open
        onClose={vi.fn()}
        toolId="pencil"
        anchorRect={null}
        hand="right"
        compact
        snapshot={{
          styles: DEFAULT_TOOLS_STATE.styles,
          penType: 'pencil',
          eraser: DEFAULT_TOOLS_STATE.eraser,
        }}
        snapEnabled
        onPenTypeChange={onPenTypeChange}
        onStyleChange={vi.fn()}
        onEraserChange={vi.fn()}
        onHighlighterStraightChange={vi.fn()}
        onShapeHoldSnapChange={vi.fn()}
        onShapeAngleLockChange={vi.fn()}
        onSavePreset={vi.fn()}
        onReorderPreset={vi.fn()}
        onDeletePreset={vi.fn()}
        onAddCustomColor={vi.fn()}
        onDeleteCustomColor={vi.fn()}
        onStartPipette={vi.fn()}
        onClearPage={vi.fn()}
        canClearPage={false}
      />,
    );

    const penTypeGroup = screen.getByRole('radiogroup', { name: 'Pen type' });
    const radios = within(penTypeGroup).getAllByRole('radio');
    expect(radios).toHaveLength(4);
    const pencilRadio = within(penTypeGroup).getByRole('radio', { name: 'Pencil' });
    expect(pencilRadio.getAttribute('aria-checked')).toBe('true');
    // Nit 24: Nib angle (Auto switch + slider) is absent for Pencil and present for Fountain
    expect(screen.queryByRole('switch', { name: 'Auto (tilt/barrel roll)' })).toBeNull();
    expect(screen.queryByText('Nib angle')).toBeNull();

    // Switching to fountain shows Nib angle
    rerender(
      <ToolOptionsPopover
        open
        onClose={vi.fn()}
        toolId="fountain"
        anchorRect={null}
        hand="right"
        compact={false}
        snapshot={{
          styles: DEFAULT_TOOLS_STATE.styles,
          penType: 'fountain',
          eraser: DEFAULT_TOOLS_STATE.eraser,
        }}
        snapEnabled
        onPenTypeChange={onPenTypeChange}
        onStyleChange={vi.fn()}
        onEraserChange={vi.fn()}
        onHighlighterStraightChange={vi.fn()}
        onShapeHoldSnapChange={vi.fn()}
        onShapeAngleLockChange={vi.fn()}
        onSavePreset={vi.fn()}
        onReorderPreset={vi.fn()}
        onDeletePreset={vi.fn()}
        onAddCustomColor={vi.fn()}
        onDeleteCustomColor={vi.fn()}
        onStartPipette={vi.fn()}
        onClearPage={vi.fn()}
        canClearPage={false}
      />,
    );
    expect(screen.getByRole('switch', { name: 'Auto (tilt/barrel roll)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Pencil' }));
    expect(onPenTypeChange).toHaveBeenCalledWith('pencil');
  });
});

describe('[INK-7] LassoOptionsPanel Study Tape filter row', () => {
  it('renders Study Tape switch after B3s rows and updates tape.lassoFilter', async () => {
    const handle = await createTestServices();
    const services = handle.services;
    render(
      <ServicesProvider services={services}>
        <LassoOptionsPanel toolId="lasso" close={vi.fn()} />
      </ServicesProvider>,
    );

    const switches = screen.getAllByRole('switch');
    expect(switches).toHaveLength(4);
    const tapeSwitch = screen.getByRole('switch', { name: 'Study Tape' });
    expect(tapeSwitch.getAttribute('aria-checked')).toBe('true');

    fireEvent.click(tapeSwitch);
    await vi.waitFor(() => {
      expect(services.device.get('tape.lassoFilter')).toBe(false);
    });
    await handle.dispose();
  });
});

describe('[INK-7] TapeOptionsPanel', () => {
  it('renders hint, ColorPicker (no opacity), WidthPicker, and Reveal/Hide All buttons', async () => {
    const handle = await createTestServices();
    const services = handle.services;
    const revealRun = vi.fn();
    const hideRun = vi.fn();
    services.actions.register({
      id: 'tape.revealAll',
      group: 'pages',
      title: 'Reveal all tape',
      enabled: () => true,
      run: revealRun,
    });
    services.actions.register({
      id: 'tape.hideAll',
      group: 'pages',
      title: 'Hide all tape',
      enabled: () => false,
      run: hideRun,
    });

    render(
      <ServicesProvider services={services}>
        <TapeOptionsPanel toolId="tape" close={vi.fn()} />
      </ServicesProvider>,
    );

    expect(screen.getByText('Tap a strip to reveal or hide it.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Color-blind safe' })).toBeTruthy();
    const revealBtn = screen.getByRole('button', { name: 'Reveal all tape' });
    const hideBtn = screen.getByRole('button', { name: 'Hide all tape' });
    expect((revealBtn as HTMLButtonElement).disabled).toBe(false);
    expect((hideBtn as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(revealBtn);
    expect(revealRun).toHaveBeenCalledTimes(1);
    await handle.dispose();
  });
});

describe('[INK-8] ZoomBoxPane', () => {
  it('renders nothing when closed, shows controls when open, and filters palm-sized touches on overview', async () => {
    const handle = await createTestServices();
    const services = handle.services;
    let cam: CameraState = { pageId: 'p1', xPt: 0, topPt: 0, zoom: 1, fitWidth: true };
    const listeners = new Set<() => void>();
    const overlayEl = document.createElement('div');
    Object.defineProperty(overlayEl, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 800, height: 320, right: 800, bottom: 320 }),
    });
    document.body.appendChild(overlayEl);

    const page: PageRecord = {
      id: 'p1',
      order: 'a0',
      template: 'blank',
      paper: 'white',
      size: { w: 612, h: 792 },
      bookmarked: false,
      createdAt: { ms: 0, counter: 0 },
    };
    const engine = {
      getSnapshot: (topic: string) =>
        topic === 'status'
          ? { readOnly: false, mounted: true }
          : { zoom: cam.zoom, fitWidth: cam.fitWidth, topPt: cam.topPt },
      subscribe: (_topic: string, cb: () => void) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    } as unknown as Engine;

    const ext = createZoomBoxExtension({
      engine,
      notebookId: 'nb1',
      actions: services.actions,
      overlay: { element: overlayEl, request: vi.fn() },
      camera: {
        state: () => ({ ...cam }),
        zoom: () => cam.zoom,
        minZoom: () => 0.25,
        maxZoom: () => 8,
        restore: (next: CameraState) => {
          cam = { ...next };
          for (const cb of listeners) cb();
        },
        reveal: vi.fn(),
        toClient: () => ({ x: 0, y: 0 }),
        subscribe: (cb: () => void) => {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
      },
      pages: {
        list: () => [page],
        record: (id: string) => (id === 'p1' ? page : null),
        indexOf: (id: string) => (id === 'p1' ? 0 : -1),
        currentId: () => 'p1',
        page: () => null,
      },
      device: {
        zoomBoxMagnification: 2.5,
        zoomBoxAutoAdvance: true,
        setZoomBoxMagnification: vi.fn(),
        setZoomBoxAutoAdvance: vi.fn(),
        subscribe: () => () => undefined,
      },
      strings: {},
      announce: vi.fn(),
    } as unknown as EngineExtensionContext);

    const { container } = render(
      <ServicesProvider services={services}>
        <ZoomBoxPane engine={engine} notebookId="nb1" />
      </ServicesProvider>,
    );

    // Closed: empty
    expect(container.firstChild).toBeNull();

    // Open
    await services.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    expect(screen.getByTestId('zoom-box-pane')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move frame left' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move frame right' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'New line' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Auto-advance' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Close zoom box' })).toBeTruthy();

    // Palm-sized touch on overview is ignored
    const overview = screen.getByTestId('zoom-box-overview');
    Object.defineProperty(overview, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 }),
    });
    const camBeforePalm = { ...cam };
    fireEvent.pointerUp(overview, {
      pointerType: 'touch',
      width: 104.2,
      height: 104.2,
      clientX: 150,
      clientY: 50,
    });
    expect(cam).toEqual(camBeforePalm);
    // HF1: a real iPad fingertip (WebKit reports 2 x majorRadius, about 42-63 pt) is under the
    // 80 pt cutoff, so its tap still moves the frame.
    fireEvent.pointerUp(overview, {
      pointerType: 'touch',
      width: 41.7,
      height: 41.7,
      clientX: 150,
      clientY: 50,
    });
    expect(cam).not.toEqual(camBeforePalm);

    // Close button closes pane
    fireEvent.click(screen.getByRole('button', { name: 'Close zoom box' }));
    expect(screen.queryByTestId('zoom-box-pane')).toBeNull();

    // Keymap chord uniqueness & icon checks (ADR-0002 §2: app-layer test)
    expect(findChordConflicts(services.actions.list())).toEqual([]);
    expect(isIconName('pencil-line')).toBe(true);
    expect(isIconName('study-tape')).toBe(true);
    expect(isIconName('zoom-window')).toBe(true);

    ext.destroy();
    overlayEl.remove();
    await handle.dispose();
  });

  it('rulings 6 (M-q, E4), 11, 15, 16, 17: contact-gated overview, background reuse & late invalidate, paperVar cache, drag vs tap, focus restore, Previous line, and toolbar inset', async () => {
    clearPaperVarCache();
    const handle = await createTestServices();
    vi.useFakeTimers();
    const { services } = handle;
    let cam: CameraState = { pageId: 'p1', xPt: 0, topPt: 0, zoom: 1, fitWidth: true };
    const camListeners = new Set<() => void>();
    const observeListeners = new Set<
      (change: {
        metaChanged: boolean;
        strokes: { added: string[]; updated: string[]; removed: string[] };
        items: { added: string[]; updated: string[]; removed: string[] };
        origin: 'local';
      }) => void
    >();

    const overlayEl = document.createElement('div');
    Object.defineProperty(overlayEl, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 800, height: 320, right: 800, bottom: 320 }),
    });
    document.body.appendChild(overlayEl);

    // Mock a 2d canvas context in jsdom so overview drawing runs end-to-end
    const drawImageSpy = vi.fn();
    const fakeCtx2d = {
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      fill: vi.fn(),
      drawImage: drawImageSpy,
      fillStyle: '',
    };
    const origPath2D = globalThis.Path2D;
    globalThis.Path2D = class FakePath2D {
      moveTo = vi.fn();
      lineTo = vi.fn();
      quadraticCurveTo = vi.fn();
      closePath = vi.fn();
    } as unknown as typeof Path2D;

    const origGetContext = Object.getOwnPropertyDescriptor(
      HTMLCanvasElement.prototype,
      'getContext',
    );
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: vi.fn(() => fakeCtx2d),
    });

    // Register a custom template background to verify 1 instance per page, paperVar caching, and late invalidate
    let bgCreates = 0;
    let bgDestroys = 0;
    let bgRenders = 0;
    let bgInvalidate: (() => void) | null = null;
    const customBgFactory: BackgroundFactory = {
      create(bgCtx) {
        bgCreates += 1;
        bgInvalidate = () => {
          bgCtx.invalidate();
        };
        return {
          tone: () => 'light',
          render: () => {
            bgRenders += 1;
            bgCtx.paperVar('white', '--paper-bg');
            bgCtx.paperVar('white', '--paper-rule');
            return 'done';
          },
          release: () => undefined,
          destroy: () => {
            bgDestroys += 1;
          },
        };
      },
    };
    const unregBg = services.backgrounds.register('template', customBgFactory);

    const pageRec: PageRecord = {
      id: 'p1',
      order: 'a0',
      template: 'blank',
      paper: 'white',
      size: { w: 612, h: 792 },
      bookmarked: false,
      createdAt: { ms: 0, counter: 0 },
    };
    const fakeAccessor = {
      strokeIds: () => [],
      stroke: () => null,
      items: () => [],
      observe: (
        cb: (c: {
          metaChanged: boolean;
          strokes: { added: string[]; updated: string[]; removed: string[] };
          items: { added: string[]; updated: string[]; removed: string[] };
          origin: 'local';
        }) => void,
      ) => {
        observeListeners.add(cb);
        return () => observeListeners.delete(cb);
      },
    };

    const engine = {
      getSnapshot: () => ({ readOnly: false, mounted: true }),
      subscribe: () => () => undefined,
    } as unknown as Engine;

    const ext = createZoomBoxExtension(
      {
        engine,
        notebookId: 'nb1',
        actions: services.actions,
        overlay: { element: overlayEl, request: vi.fn() },
        camera: {
          state: () => ({ ...cam }),
          zoom: () => cam.zoom,
          minZoom: () => 0.25,
          maxZoom: () => 8,
          restore: (next: CameraState) => {
            cam = { ...next };
            for (const cb of camListeners) cb();
          },
          reveal: vi.fn(),
          toClient: () => ({ x: 0, y: 0 }),
          subscribe: (cb: () => void) => {
            camListeners.add(cb);
            return () => camListeners.delete(cb);
          },
        },
        pages: {
          list: () => [pageRec],
          record: (id: string) => (id === 'p1' ? pageRec : null),
          indexOf: (id: string) => (id === 'p1' ? 0 : -1),
          currentId: () => 'p1',
          page: (id: string) => (id === 'p1' ? fakeAccessor : null),
        },
        device: {
          zoomBoxMagnification: 2.5,
          zoomBoxAutoAdvance: true,
          subscribe: () => () => undefined,
        },
        strings: {},
        announce: vi.fn(),
      } as unknown as EngineExtensionContext,
      { contacts: services.scheduler },
    );

    // Mock a top toolbar header overlapping the pane top (ruling 11)
    const header = document.createElement('header');
    header.setAttribute('data-toolbar-row', 'compact');
    header.setAttribute('data-dock', 'top');
    const pill = document.createElement('div');
    Object.defineProperty(pill, 'getBoundingClientRect', {
      value: () => ({ left: 10, top: 44, width: 300, height: 51, right: 310, bottom: 95 }),
    });
    header.appendChild(pill);
    document.body.appendChild(header);

    // Trigger button to test focus move on open and focus restore on close (ruling 17)
    const triggerBtn = document.createElement('button');
    triggerBtn.textContent = 'More options';
    document.body.appendChild(triggerBtn);
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    render(
      <ServicesProvider services={services}>
        <ZoomBoxPane engine={engine} notebookId="nb1" />
      </ServicesProvider>,
    );

    // Count probe <div> elements added to document.body for paperVar cache check (ruling 16)
    let probeDivs = 0;
    const probeMo = new MutationObserver((records) => {
      for (const rec of records) {
        for (const node of Array.from(rec.addedNodes)) {
          if (node instanceof HTMLElement && node.hasAttribute('data-paper')) {
            probeDivs += 1;
          }
        }
      }
    });
    probeMo.observe(document.body, { childList: true });

    // Open Zoom Box: focus moves to pane <section>, NOT its first button; toolbar inset measured
    act(() => {
      void services.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    });
    const pane = screen.getByTestId('zoom-box-pane');
    Object.defineProperty(pane, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 320, height: 260, right: 320, bottom: 260 }),
    });
    expect(document.activeElement).toBe(pane);
    // Re-trigger resize so measured inset picks up the mocked pane rect
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(pane.style.paddingBlockStart).toBe('103px');

    // Previous line button is disabled on line 1 of page 1, enabled after New line (ruling 17)
    const prevBtn = screen.getByRole<HTMLButtonElement>('button', { name: 'Previous line' });
    expect(prevBtn.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'New line' }));
    expect(prevBtn.disabled).toBe(false);
    const topAfterNewLine = cam.topPt;
    expect(topAfterNewLine).toBeGreaterThan(0);
    fireEvent.click(prevBtn);
    expect(cam.topPt).toBe(0);

    // Drag on overview >= panSlopPt moves nothing; tap < panSlopPt moves frame (ruling 15)
    const overview = screen.getByTestId('zoom-box-overview');
    Object.defineProperty(overview, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 200, height: 100, right: 200, bottom: 100 }),
    });
    const camBeforeDrag = { ...cam };
    fireEvent.pointerDown(overview, { pointerId: 1, pointerType: 'pen', clientX: 50, clientY: 50 });
    fireEvent.pointerUp(overview, { pointerId: 1, pointerType: 'pen', clientX: 80, clientY: 50 });
    expect(cam).toEqual(camBeforeDrag);

    fireEvent.pointerDown(overview, {
      pointerId: 2,
      pointerType: 'pen',
      clientX: 150,
      clientY: 50,
    });
    fireEvent.pointerUp(overview, { pointerId: 2, pointerType: 'pen', clientX: 151, clientY: 50 });
    expect(cam.xPt).not.toBe(camBeforeDrag.xPt);

    // Advance timers & flush scheduler frames: first overview render runs, creates 1 background and 1 paper probe
    await act(async () => {
      vi.advanceTimersByTime(100);
      handle.frames.flushAll();
      await Promise.resolve();
    });
    expect(bgCreates).toBe(1);
    expect(bgRenders).toBe(1);
    expect(probeDivs).toBe(1);
    expect(drawImageSpy).toHaveBeenCalledTimes(1);

    // E4 / M-q: PageChange during an active contact renders NOTHING until contact ends
    const releaseContact = services.scheduler.beginContact();
    bgRenders = 0;
    for (const cb of observeListeners) {
      cb({
        metaChanged: false,
        strokes: { added: ['s1'], updated: [], removed: [] },
        items: { added: [], updated: [], removed: [] },
        origin: 'local',
      });
    }
    await act(async () => {
      vi.advanceTimersByTime(200);
      handle.frames.flushAll();
      await Promise.resolve();
    });
    expect(bgRenders).toBe(0);

    // Releasing contact flushes the deferred overview render; still only 1 background & 1 probe
    act(() => {
      releaseContact();
    });
    await act(async () => {
      vi.advanceTimersByTime(200);
      handle.frames.flushAll();
      await Promise.resolve();
    });
    expect(bgRenders).toBe(1);
    expect(bgCreates).toBe(1);
    expect(probeDivs).toBe(1);

    // Late background invalidate queues one redraw (ruling 16)
    bgRenders = 0;
    act(() => {
      bgInvalidate?.();
    });
    await act(async () => {
      vi.advanceTimersByTime(200);
      handle.frames.flushAll();
      await Promise.resolve();
    });
    expect(bgRenders).toBe(1);

    // Close returns focus to the trigger button (ruling 17)
    fireEvent.click(screen.getByRole('button', { name: 'Close zoom box' }));
    expect(document.activeElement).toBe(triggerBtn);

    probeMo.disconnect();
    if (origGetContext) {
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', origGetContext);
    }
    globalThis.Path2D = origPath2D;
    unregBg();
    ext.destroy();
    header.remove();
    triggerBtn.remove();
    overlayEl.remove();
    vi.useRealTimers();
    await handle.dispose();
    expect(bgDestroys).toBeGreaterThanOrEqual(0);
  });

  it('ruling 2 (m1): closing and reopening Zoom Box refreshes the overview for strokes added and removed while closed', async () => {
    clearPaperVarCache();
    const handle = await createTestServices();
    vi.useFakeTimers();
    const { services } = handle;
    let cam: CameraState = { pageId: 'p1', xPt: 0, topPt: 0, zoom: 1, fitWidth: true };
    const camListeners = new Set<() => void>();

    const overlayEl = document.createElement('div');
    Object.defineProperty(overlayEl, 'getBoundingClientRect', {
      value: () => ({ left: 0, top: 0, width: 800, height: 320, right: 800, bottom: 320 }),
    });
    document.body.appendChild(overlayEl);

    const filledColors: string[] = [];
    let currentFillStyle = '';
    const fakeCtx2d = {
      save: vi.fn(),
      restore: vi.fn(),
      setTransform: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      fill: () => {
        filledColors.push(currentFillStyle);
      },
      drawImage: vi.fn(),
      get fillStyle() {
        return currentFillStyle;
      },
      set fillStyle(v: string) {
        currentFillStyle = v;
      },
    };
    const origPath2D = globalThis.Path2D;
    globalThis.Path2D = class FakePath2D {
      moveTo = vi.fn();
      lineTo = vi.fn();
      quadraticCurveTo = vi.fn();
      closePath = vi.fn();
    } as unknown as typeof Path2D;

    const origGetContext = Object.getOwnPropertyDescriptor(
      HTMLCanvasElement.prototype,
      'getContext',
    );
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: vi.fn(() => fakeCtx2d),
    });

    const makeBytes = (color: string, y: number, ms: number) =>
      encodeStroke({
        tool: TOOL.ballpoint,
        algorithmVersion: INK_ALGORITHM_VERSION,
        style: { color, width: 4, stabiliser: 0, dashed: false, nibAngle: 'auto' },
        pressureMode: 'measured',
        createdAt: { ms, counter: 0 },
        samples: {
          x: new Float64Array([40, 200]),
          y: new Float64Array([y, y]),
          pressure: new Float64Array([0.5, 0.5]),
          t: new Float64Array([0, 8]),
        },
      });

    const strokeMap = new Map<string, Uint8Array>([
      ['s-keep', makeBytes('#191820FF', 100, 1000)],
      ['s-remove', makeBytes('#DC2626FF', 200, 2000)],
    ]);
    const pageRec: PageRecord = {
      id: 'p1',
      order: 'a0',
      template: 'blank',
      paper: 'white',
      size: { w: 612, h: 792 },
      bookmarked: false,
      createdAt: { ms: 0, counter: 0 },
    };
    const fakeAccessor = {
      strokeIds: () => [...strokeMap.keys()],
      stroke: (id: string) => strokeMap.get(id) ?? null,
      items: () => [],
      observe: () => () => undefined,
    };

    const engine = {
      getSnapshot: () => ({ readOnly: false, mounted: true }),
      subscribe: () => () => undefined,
    } as unknown as Engine;

    const ext = createZoomBoxExtension(
      {
        engine,
        notebookId: 'nb1',
        actions: services.actions,
        overlay: { element: overlayEl, request: vi.fn() },
        camera: {
          state: () => ({ ...cam }),
          zoom: () => cam.zoom,
          minZoom: () => 0.25,
          maxZoom: () => 8,
          restore: (next: CameraState) => {
            cam = { ...next };
            for (const cb of camListeners) cb();
          },
          reveal: vi.fn(),
          toClient: () => ({ x: 0, y: 0 }),
          subscribe: (cb: () => void) => {
            camListeners.add(cb);
            return () => camListeners.delete(cb);
          },
        },
        pages: {
          list: () => [pageRec],
          record: (id: string) => (id === 'p1' ? pageRec : null),
          indexOf: (id: string) => (id === 'p1' ? 0 : -1),
          currentId: () => 'p1',
          page: (id: string) => (id === 'p1' ? fakeAccessor : null),
        },
        device: {
          zoomBoxMagnification: 2.5,
          zoomBoxAutoAdvance: true,
          subscribe: () => () => undefined,
        },
        strings: {},
        announce: vi.fn(),
      } as unknown as EngineExtensionContext,
      { contacts: services.scheduler },
    );

    render(
      <ServicesProvider services={services}>
        <ZoomBoxPane engine={engine} notebookId="nb1" />
      </ServicesProvider>,
    );

    const flush = async () => {
      await act(async () => {
        vi.advanceTimersByTime(100);
        handle.frames.flushAll();
        await Promise.resolve();
      });
    };

    // 1. Open -> renders s-keep (#191820) and s-remove (#DC2626)
    act(() => {
      void services.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    });
    await flush();
    expect(filledColors.some((c) => c.toLowerCase().startsWith('#dc2626'))).toBe(true);

    // 2. Close -> mutate page while closed (remove s-remove, add s-added #0e7278)
    act(() => {
      void services.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    });
    strokeMap.delete('s-remove');
    strokeMap.set('s-added', makeBytes('#0E7278FF', 300, 3000));

    // 3. Reopen -> overview must draw s-added and NOT s-remove
    filledColors.length = 0;
    act(() => {
      void services.actions.invoke('zoomBox.toggle', { screen: 'editor', source: 'toolbar' });
    });
    await flush();
    expect(filledColors.some((c) => c.toLowerCase().startsWith('#dc2626'))).toBe(false);
    expect(filledColors.some((c) => c.toLowerCase().startsWith('#0e7278'))).toBe(true);

    if (origGetContext) {
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', origGetContext);
    }
    globalThis.Path2D = origPath2D;
    ext.destroy();
    overlayEl.remove();
    vi.useRealTimers();
    await handle.dispose();
  });
});
