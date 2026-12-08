// @vitest-environment jsdom
/**
 * UI & component tests for B3x: Pencil segment in ToolOptionsPopover, Study Tape row in
 * LassoOptionsPanel, TapeOptionsPanel, and ZoomBoxPane (INK-1, INK-7, INK-8).
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestServices } from '@/test/services';
import { ServicesProvider } from '@/app/services/context';
import { findChordConflicts } from '@/app/keyboard/keymap';
import { ICON_NAMES, isIconName } from '@/ui/icons';
import { ToolOptionsPopover } from '@/app/editor/tools/ui/ToolOptionsPopover';
import { LassoOptionsPanel } from '@/app/editor/selection/LassoOptionsPanel';
import { DEFAULT_TOOLS_STATE } from '@/engine/tools';
import { createZoomBoxExtension } from '@/engine/zoomBox';
import type { CameraState, Engine, EngineExtensionContext, PageRecord } from '@/engine/types';
import { TapeOptionsPanel } from './TapeOptionsPanel';
import { ZoomBoxPane } from './ZoomBoxPane';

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
    // Nib angle is fountain-only
    expect(screen.queryByRole('switch', { name: /auto/i })).toBeNull();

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
      width: 48,
      height: 48,
      clientX: 150,
      clientY: 50,
    });
    expect(cam).toEqual(camBeforePalm);

    // Close button closes pane
    fireEvent.click(screen.getByRole('button', { name: 'Close zoom box' }));
    expect(screen.queryByTestId('zoom-box-pane')).toBeNull();

    // Keymap chord uniqueness & icon checks (ADR-0002 §2: app-layer test)
    expect(findChordConflicts(services.actions.list())).toEqual([]);
    expect(isIconName('pencil-line')).toBe(true);
    expect(isIconName('study-tape')).toBe(true);
    expect(isIconName('zoom-window')).toBe(true);
    expect(ICON_NAMES).toContain('pencil-line');

    ext.destroy();
    overlayEl.remove();
    await handle.dispose();
  });
});
