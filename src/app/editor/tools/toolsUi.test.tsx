import { useState, type JSX } from 'react';
import * as fc from 'fast-check';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOOL, oklchToHexClamped } from '@/ink';
import { DEFAULT_PEN_STYLE, DEFAULT_TOOLS_STATE, parseToolbarPrefs } from '@/engine/tools/prefs';
import {
  BALLPOINT_ID,
  ERASER_ID,
  FINELINER_ID,
  FOUNTAIN_ID,
  HIGHLIGHTER_ID,
  SHAPE_ID,
  createBallpoint,
  createEraser,
  createFineliner,
  createFountain,
  createHighlighter,
  createShapeTool,
  installTools,
} from '@/engine/tools';
import type { Engine, HistoryMeta, ToolId, ToolSettingsSnapshot } from '@/engine/types';
import { createActionRegistry } from '@/engine/actions';
import { createToolRegistry } from '@/engine/registries';
import { createNotebookHistory } from '@/model';
import { createMemoryDocs, createModelKit } from '@/engine/__fixtures__/model';
import { createFakeClock } from '@/test/data';
import { ServicesProvider } from '@/app/services';
import { createTestServices } from '@/test/services';
import { OverlayHost } from '@/ui/overlays';
import { Icon } from '@/ui/icons';
import type { ToolbarItem } from '@/ui/toolbar';
import { ColorPicker } from './ui/ColorPicker';
import {
  DockPopover,
  HoverPreviewRows,
  RADIAL_DIAMETER_PT,
  RADIAL_EDGE_BAND_PT,
  RadialOverlay,
  RadialQuickMenu,
  ToolOptionsPopover,
  ToolbarPresetsSection,
  ToolsUiOverlay,
  WritingHandRows,
  applyToolbarOrder,
  placeRadial,
  toolsUiStore,
} from './index';

const ORIG_INNER_WIDTH = window.innerWidth;
const ORIG_INNER_HEIGHT = window.innerHeight;

afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'innerWidth', { value: ORIG_INNER_WIDTH, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: ORIG_INNER_HEIGHT, configurable: true });
});

describe('B3 pure UI helpers (toolbarOrder, placeRadial)', () => {
  it('toolbarOrder permutes tool slots while keeping exact slot counts and moves hidden tools to More', () => {
    const baseItems: ToolbarItem[] = [
      { id: 'back', slot: 'back', label: 'Back', icon: 'chevron-left' },
      { id: 'tool.select:pen', slot: 'pen', label: 'Pen', icon: 'pen' },
      {
        id: 'tool.select:highlighter',
        slot: 'highlighter',
        label: 'Highlighter',
        icon: 'highlighter',
      },
      { id: 'tool.select:eraser', slot: 'eraser', label: 'Eraser', icon: 'eraser' },
      { id: 'tool.select:shape', slot: 'shapes', label: 'Shapes', icon: 'shapes' },
      { id: 'more', slot: 'more', label: 'More', icon: 'ellipsis' },
    ];

    const reordered = applyToolbarOrder(baseItems, ['eraser', 'shapes', 'pen'], []);
    expect(reordered.items).toHaveLength(baseItems.length);
    expect(reordered.hiddenMoreItems).toHaveLength(0);
    const toolSlots = reordered.items.filter((i) => i.id.startsWith('tool.select:'));
    expect(toolSlots.map((i) => [i.id, i.slot])).toEqual([
      ['tool.select:eraser', 'pen'],
      ['tool.select:shape', 'highlighter'],
      ['tool.select:pen', 'eraser'],
      ['tool.select:highlighter', 'shapes'],
    ]);

    const withHidden = applyToolbarOrder(baseItems, ['eraser', 'pen'], ['shapes']);
    expect(withHidden.items).toHaveLength(baseItems.length - 1);
    expect(withHidden.hiddenMoreItems).toHaveLength(1);
    expect(withHidden.hiddenMoreItems[0]?.id).toBe('tool.select:shape');
    expect(withHidden.hiddenMoreItems[0]?.group).toBe('tools');
  });

  it('fast-check: placeRadial stays inside safe area and outside top-left 72×44 zone for any viewport >= 320 pt', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -500, max: 2000, noNaN: true }),
        fc.double({ min: -500, max: 2000, noNaN: true }),
        fc.integer({ min: 320, max: 1600 }),
        fc.integer({ min: 320, max: 1600 }),
        (x, y, width, height) => {
          const p = placeRadial({ x, y }, { width, height });
          expect(p.left).toBeGreaterThanOrEqual(RADIAL_EDGE_BAND_PT - 0.01);
          expect(p.top).toBeGreaterThanOrEqual(RADIAL_EDGE_BAND_PT - 0.01);
          expect(p.left + RADIAL_DIAMETER_PT).toBeLessThanOrEqual(
            width - RADIAL_EDGE_BAND_PT + 0.01,
          );
          expect(p.top + RADIAL_DIAMETER_PT).toBeLessThanOrEqual(
            height - RADIAL_EDGE_BAND_PT + 0.01,
          );
          const overlapsWindowControls = p.left < 72 && p.top < 44;
          expect(overlapsWindowControls).toBe(false);
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('B3 Settings exports (ToolbarPresetsSection, HoverPreviewRows, WritingHandRows)', () => {
  it('HoverPreviewRows and WritingHandRows read and write device settings', async () => {
    const handle = await createTestServices();
    try {
      render(
        <ServicesProvider services={handle.services}>
          <HoverPreviewRows />
          <WritingHandRows />
        </ServicesProvider>,
      );

      const hoverSwitch = screen.getByRole('switch', { name: 'Apple Pencil hover preview' });
      expect(hoverSwitch.getAttribute('aria-checked')).toBe('true');
      fireEvent.click(hoverSwitch);
      expect(handle.services.device.get('hoverPreview')).toBe(false);

      const leftRadio = screen.getByRole('radio', { name: 'Left-handed' });
      fireEvent.click(leftRadio);
      expect(handle.services.device.get('handedness')).toBe('left');
    } finally {
      await handle.dispose();
    }
  });

  it('ToolbarPresetsSection handles dock, puck corner, tool reorder/hide, preset rename/reorder/delete, and radial slots + reset', async () => {
    const handle = await createTestServices();
    try {
      const { prefs, actions, device } = handle.services;

      // Seed 2 presets and 2 registered actions BEFORE spying so spies only observe UI writes
      prefs.accessor.setPreset('p1', {
        name: 'Note Pen',
        tool: TOOL.ballpoint,
        color: '#191820FF',
        width: 2,
        stabiliser: 0,
      });
      prefs.accessor.setPreset('p2', {
        name: 'Title Pen',
        tool: TOOL.fountain,
        color: '#7151B8FF',
        width: 4,
        stabiliser: 20,
      });
      actions.register({
        id: 'tool.select:pen',
        group: 'tools',
        title: 'Pen',
        enabled: () => true,
        run: () => undefined,
      });
      actions.register({
        id: 'tool.select:highlighter',
        group: 'tools',
        title: 'Highlighter',
        enabled: () => true,
        run: () => undefined,
      });

      const setSpy = vi.spyOn(prefs.accessor, 'set');
      const setPresetSpy = vi.spyOn(prefs.accessor, 'setPreset');
      const deletePresetSpy = vi.spyOn(prefs.accessor, 'deletePreset');

      render(
        <ServicesProvider services={handle.services}>
          <OverlayHost>
            <ToolbarPresetsSection />
          </OverlayHost>
        </ServicesProvider>,
      );

      // Change dock to Left (writes whole prefs.toolbar object)
      fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
      expect(parseToolbarPrefs(prefs.accessor.get('toolbar')).dock).toBe('left');
      const toolbarCalls = setSpy.mock.calls.filter(([k]) => k === 'toolbar');
      expect(toolbarCalls.length).toBeGreaterThan(0);
      for (const [, val] of toolbarCalls) {
        expect(val).toBeDefined();
        const parsed = parseToolbarPrefs(val);
        expect(parsed.dock).toBeTypeOf('string');
        expect(Array.isArray(parsed.order)).toBe(true);
        expect(Array.isArray(parsed.hidden)).toBe(true);
      }

      // Change puck corner to Bottom right (click + APG keyboard navigation)
      const cornerGroup = screen.getByRole('radiogroup', { name: 'Focus puck corner' });
      const cornerButtons = Array.from(
        cornerGroup.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
      );
      expect(cornerButtons.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1]);
      const firstCorner = cornerButtons[0];
      if (!firstCorner) throw new Error('missing first corner radio');
      fireEvent.keyDown(firstCorner, { key: 'ArrowDown' });
      expect(device.get('toolbar.puckCorner')).toBe('topLeft');
      fireEvent.click(screen.getByRole('radio', { name: 'Bottom right' }));
      expect(device.get('toolbar.puckCorner')).toBe('bottomRight');
      expect(cornerButtons.map((b) => b.tabIndex)).toEqual([-1, -1, -1, -1, 0]);

      // Hide Shapes tool
      fireEvent.click(screen.getByRole('switch', { name: 'Shapes' }));
      expect(parseToolbarPrefs(prefs.accessor.get('toolbar')).hidden).toContain('shapes');

      // Reorder tool: Move Highlighter up
      fireEvent.click(screen.getByRole('button', { name: 'Move up Highlighter' }));
      expect(parseToolbarPrefs(prefs.accessor.get('toolbar')).order[0]).toBe('highlighter');

      // Unavailable radial slot (lasso is not registered) shows unavailable label
      expect(screen.getByRole('button', { name: 'Lasso (unavailable)' })).toBeTruthy();

      // Customize slot 1 via ContextMenu, then Reset to defaults deletes radialSlots
      fireEvent.click(screen.getByRole('button', { name: 'Pen' }));
      fireEvent.click(screen.getByRole('menuitem', { name: 'Highlighter' }));
      expect(parseToolbarPrefs(prefs.accessor.get('toolbar')).radialSlots?.[0]?.actionId).toBe(
        'tool.select:highlighter',
      );

      fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
      expect(parseToolbarPrefs(prefs.accessor.get('toolbar')).radialSlots).toBeUndefined();

      // Preset reorder: move second preset ("Title Pen") up -> writes ONLY moved entry's order
      setPresetSpy.mockClear();
      const presetMoveUps = screen.getAllByRole('button', { name: 'Move up' });
      const secondPresetMoveUp = presetMoveUps[1];
      if (!secondPresetMoveUp) throw new Error('missing Move up button');
      fireEvent.click(secondPresetMoveUp);
      expect(setPresetSpy).toHaveBeenCalledTimes(1);
      expect(setPresetSpy.mock.calls[0]?.[0]).toBe('p2');
      expect(typeof setPresetSpy.mock.calls[0]?.[2]).toBe('string');

      // Preset rename
      setPresetSpy.mockClear();
      const renameBtns = screen.getAllByRole('button', { name: 'Rename' });
      const firstRename = renameBtns[0];
      if (!firstRename) throw new Error('missing Rename button');
      fireEvent.click(firstRename);
      const nameInput = screen.getByRole('textbox', { name: 'Rename' });
      fireEvent.change(nameInput, { target: { value: 'Heading Pen' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(setPresetSpy).toHaveBeenCalledWith(
        'p2',
        expect.objectContaining({ name: 'Heading Pen' }),
        expect.any(String),
      );

      // Preset delete uses deletePreset, never set('presets', ...) or set('palette', ...)
      const deleteButtons = screen.getAllByRole('button', { name: 'Remove' });
      const firstDelete = deleteButtons[0];
      expect(firstDelete).toBeDefined();
      if (firstDelete) fireEvent.click(firstDelete);
      expect(deletePresetSpy).toHaveBeenCalledWith('p2');
      expect(setSpy.mock.calls.some(([k]) => k === 'presets' || k === 'palette')).toBe(false);
    } finally {
      await handle.dispose();
    }
  });
});

describe('B3 ToolOptionsPopover & RadialQuickMenu', () => {
  it.each(['fountain', 'highlighter', 'shape'] as const)(
    '%s opens with its picker on the first render',
    (toolId) => {
      const snap: ToolSettingsSnapshot = {
        ...DEFAULT_TOOLS_STATE,
        penType: 'fountain',
        styles: {
          ...DEFAULT_TOOLS_STATE.styles,
          fountain: { ...DEFAULT_PEN_STYLE, nibAngle: 45 },
        },
        presets: [],
        customColors: [],
        usbcPressureSeen: true,
      };

      render(
        <OverlayHost>
          <ToolOptionsPopover
            open
            onClose={() => undefined}
            toolId={toolId}
            anchorRect={{ left: 100, top: 60, right: 144, bottom: 104, width: 44, height: 44 }}
            hand="right"
            compact={false}
            snapshot={snap}
            snapEnabled
            onPenTypeChange={() => undefined}
            onStyleChange={() => undefined}
            onEraserChange={() => undefined}
            onHighlighterStraightChange={() => undefined}
            onShapeHoldSnapChange={() => undefined}
            onShapeAngleLockChange={() => undefined}
            onSavePreset={() => undefined}
            onReorderPreset={() => undefined}
            onDeletePreset={() => undefined}
            onAddCustomColor={() => undefined}
            onDeleteCustomColor={() => undefined}
            onStartPipette={() => undefined}
            onClearPage={() => undefined}
            canClearPage={false}
          />
        </OverlayHost>,
      );

      if (toolId === 'shape') {
        expect(screen.getByRole('radiogroup', { name: 'Color palette' })).toBeTruthy();
        return;
      }
      expect(screen.getByRole('tab', { name: 'Custom' })).toBeTruthy();
      if (toolId === 'highlighter') return;
      const tab = screen.getByRole('tab', { name: 'Color-blind safe' });
      expect(screen.getByText('Velocity width active for USB-C Pencil')).toBeTruthy();
      expect(screen.getByLabelText('Nib angle')).toBeTruthy();
      fireEvent.click(tab);
      expect(document.body.textContent).not.toContain('Okabe-Ito');
    },
  );

  it('Shapes popover renders Hold to snap, Auto-fill closed shapes and Snap angle lock in that order, and toggles Auto-fill', () => {
    const onHoldSnap = vi.fn();
    const onAutoFill = vi.fn();
    render(
      <OverlayHost>
        <ToolOptionsPopover
          open
          onClose={() => undefined}
          toolId="shape"
          anchorRect={{ left: 100, top: 60, right: 144, bottom: 104, width: 44, height: 44 }}
          hand="right"
          compact={false}
          snapshot={{ ...DEFAULT_TOOLS_STATE, presets: [], customColors: [] }}
          snapEnabled
          onPenTypeChange={() => undefined}
          onStyleChange={() => undefined}
          onEraserChange={() => undefined}
          onHighlighterStraightChange={() => undefined}
          onShapeHoldSnapChange={onHoldSnap}
          onShapeAngleLockChange={() => undefined}
          onShapeAutoFillChange={onAutoFill}
          onSavePreset={() => undefined}
          onReorderPreset={() => undefined}
          onDeletePreset={() => undefined}
          onAddCustomColor={() => undefined}
          onDeleteCustomColor={() => undefined}
          onStartPipette={() => undefined}
          onClearPage={() => undefined}
          canClearPage={false}
        />
      </OverlayHost>,
    );

    const holdSnap = screen.getByRole('switch', { name: 'Hold to snap with any pen' });
    const autoFill = screen.getByRole('switch', { name: 'Auto-fill closed shapes' });
    const angleLock = screen.getByRole('switch', { name: 'Snap angle lock' });
    expect(
      holdSnap.compareDocumentPosition(autoFill) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      autoFill.compareDocumentPosition(angleLock) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(autoFill.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(autoFill);
    expect(onAutoFill).toHaveBeenCalledWith(true);
    fireEvent.click(holdSnap);
    expect(onHoldSnap).toHaveBeenCalledWith(false);
  });

  it('RadialQuickMenu exposes role=menu, skips unregistered actions, and invokes with source=radial', async () => {
    const handle = await createTestServices();
    try {
      const invoked: string[] = [];
      handle.services.actions.register({
        id: 'tool.select:pen',
        group: 'tools',
        title: 'Pen',
        icon: 'pen',
        enabled: () => true,
        run: (ctx) => {
          invoked.push(ctx.source);
        },
      });
      const onClose = vi.fn();

      render(
        <OverlayHost>
          <RadialQuickMenu
            open
            onClose={onClose}
            point={{ x: 400, y: 400 }}
            viewport={{ width: 1180, height: 820 }}
            slots={[{ actionId: 'tool.select:pen' }, { actionId: 'unregistered.action' }]}
            actions={handle.services.actions}
          />
        </OverlayHost>,
      );

      expect(screen.getByRole('menu', { name: 'Open radial palette' })).toBeTruthy();
      const items = screen.getAllByRole('menuitem');
      expect(items).toHaveLength(1);
      const firstItem = items[0];
      if (firstItem) fireEvent.click(firstItem);
      expect(invoked).toEqual(['radial']);
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      await handle.dispose();
    }
  });

  it('ruling 13 nit 23: RadialQuickMenu closes on Tab key', async () => {
    const handle = await createTestServices();
    try {
      handle.services.actions.register({
        id: 'tool.select:pen',
        group: 'tools',
        title: 'Pen',
        icon: 'pen',
        enabled: () => true,
        run: () => undefined,
      });
      const onClose = vi.fn();
      render(
        <OverlayHost>
          <RadialQuickMenu
            open
            onClose={onClose}
            point={{ x: 400, y: 400 }}
            viewport={{ width: 1180, height: 820 }}
            slots={[{ actionId: 'tool.select:pen' }]}
            actions={handle.services.actions}
          />
        </OverlayHost>,
      );
      const menu = screen.getByRole('menu', { name: 'Open radial palette' });
      fireEvent.keyDown(menu, { key: 'Tab' });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      await handle.dispose();
    }
  });

  it('ruling 13 nit 22: ColorPicker preserves alpha on 6-digit hex, disables Delete for unsaved colour, and exposes group/tabpanel roles', () => {
    const onChange = vi.fn();
    const onAddCustom = vi.fn();
    const onDeleteCustom = vi.fn();

    render(
      <ColorPicker
        mode="pen"
        value="#FF000080"
        customColors={[{ id: 'c1', order: 'a0', hex: '#123456FF' }]}
        onChange={onChange}
        onAddCustomColor={onAddCustom}
        onDeleteCustomColor={onDeleteCustom}
        onStartPipette={() => undefined}
      />,
    );

    expect(screen.getByRole('tabpanel')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Custom' }));
    expect(screen.getByRole('group', { name: 'Paper preview' })).toBeTruthy();

    // Save button uses toolOptions.addCustomColor
    expect(screen.getByRole('button', { name: 'Save custom color' })).toBeTruthy();

    // Delete is disabled because #FF000080 is not in customColors
    const deleteBtn = screen.getByRole<HTMLButtonElement>('button', { name: 'Delete' });
    expect(deleteBtn.disabled).toBe(true);

    // Entering a 6-digit hex keeps the current alpha (80)
    const hexInput = screen.getByLabelText('Hex color');
    fireEvent.change(hexInput, { target: { value: '#00FF00' } });
    expect(onChange).toHaveBeenCalledWith('#00FF0080');
  });

  it('D4c issue 10: ColorPicker square pick model matches rendered gradient at bottom-center, top-right, top-left, and center', () => {
    const parseRgb = (hex: string): [number, number, number] => [
      Number.parseInt(hex.slice(1, 3), 16),
      Number.parseInt(hex.slice(3, 5), 16),
      Number.parseInt(hex.slice(5, 7), 16),
    ];
    const maxChannelDiff = (a: string, b: string): number => {
      const [ar, ag, ab] = parseRgb(a);
      const [br, bg, bb] = parseRgb(b);
      return Math.max(Math.abs(ar - br), Math.abs(ag - bg), Math.abs(ab - bb));
    };

    const onChange = vi.fn();
    render(
      <ColorPicker
        mode="pen"
        value="#7151B8FF"
        customColors={[]}
        onChange={onChange}
        onAddCustomColor={() => undefined}
        onDeleteCustomColor={() => undefined}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Custom' }));

    // Set hue to 30° (the hue from D4c-review.md issue 10)
    const hueSlider = screen.getByRole('slider', { name: 'Hue' });
    fireEvent.change(hueSlider, { target: { value: '30' } });
    onChange.mockClear();

    const square = screen.getByRole('group', { name: 'Lightness and chroma' });
    vi.spyOn(square, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const bottomHex = oklchToHexClamped(0.15, 0, 30);
    const topLeftHex = oklchToHexClamped(0.93, 0, 30);
    const topRightHex = oklchToHexClamped(0.65, 0.24, 30);

    // Bottom-center (u = 0.5, v = 0): neutral near-black, not chromatic dark red
    fireEvent.pointerDown(square, { clientX: 100, clientY: 100, buttons: 1, pointerId: 1 });
    const bottomCenterPicked = String(onChange.mock.lastCall?.[0] ?? '');
    expect(maxChannelDiff(bottomCenterPicked, bottomHex)).toBeLessThanOrEqual(1);

    // Top-right (u = 1, v = 1): saturated top-right gradient stop, not pale washed-out tint
    fireEvent.pointerDown(square, { clientX: 200, clientY: 0, buttons: 1, pointerId: 1 });
    const topRightPicked = String(onChange.mock.lastCall?.[0] ?? '');
    expect(maxChannelDiff(topRightPicked, topRightHex)).toBeLessThanOrEqual(1);

    // Top-left (u = 0, v = 1): neutral near-white
    fireEvent.pointerDown(square, { clientX: 0, clientY: 0, buttons: 1, pointerId: 1 });
    const topLeftPicked = String(onChange.mock.lastCall?.[0] ?? '');
    expect(maxChannelDiff(topLeftPicked, topLeftHex)).toBeLessThanOrEqual(1);

    // Center (u = 0.5, v = 0.5): bilinear sRGB composite of the two CSS gradients, and thumb sits at (50%, 50%)
    fireEvent.pointerDown(square, { clientX: 100, clientY: 50, buttons: 1, pointerId: 1 });
    const centerPicked = String(onChange.mock.lastCall?.[0] ?? '');
    const [bR, bG, bB] = parseRgb(bottomHex);
    const [tlR, tlG, tlB] = parseRgb(topLeftHex);
    const [trR, trG, trB] = parseRgb(topRightHex);
    const expectedCenter = `#${[
      Math.round(0.5 * bR + 0.5 * (0.5 * tlR + 0.5 * trR)),
      Math.round(0.5 * bG + 0.5 * (0.5 * tlG + 0.5 * trG)),
      Math.round(0.5 * bB + 0.5 * (0.5 * tlB + 0.5 * trB)),
    ]
      .map((c) => c.toString(16).padStart(2, '0').toUpperCase())
      .join('')}`;
    expect(maxChannelDiff(centerPicked, expectedCenter)).toBeLessThanOrEqual(1);

    const thumb = square.querySelector('span');
    expect(thumb?.style.left).toBe('50%');
    expect(thumb?.style.top).toBe('50%');
  });

  it('V1 issue 7 & nit 6: ColorPicker syncs hue, square thumb, and hex input on swatch tap, typed hex, and bright-white clamp', () => {
    function ControlledPicker(): JSX.Element {
      const [color, setColor] = useState('#7151B8FF');
      return (
        <ColorPicker
          mode="pen"
          value={color}
          customColors={[]}
          onChange={setColor}
          onAddCustomColor={() => undefined}
          onDeleteCustomColor={() => undefined}
        />
      );
    }

    render(<ControlledPicker />);

    // 1. Tap a curated swatch with a very different hue (Deep Teal)
    fireEvent.click(screen.getByRole('radio', { name: 'Deep Teal' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Custom' }));

    const hueSlider = screen.getByRole<HTMLInputElement>('slider', { name: 'Hue' });
    const tealHue = Number(hueSlider.value);
    expect(tealHue).toBeGreaterThan(150);
    expect(tealHue).toBeLessThan(215);

    const square = screen.getByRole('group', { name: 'Lightness and chroma' });
    const thumb = square.querySelector('span');
    expect(thumb).toBeTruthy();
    const tealLeft = Number.parseFloat(thumb?.style.left ?? '0');
    expect(tealLeft).toBeGreaterThan(10);

    // 2. Type a new hex value (#D95F02, orange, hue ~55°)
    const hexInput = screen.getByLabelText<HTMLInputElement>('Hex color');
    fireEvent.change(hexInput, { target: { value: '#D95F02' } });
    const orangeHue = Number(hueSlider.value);
    expect(orangeHue).toBeGreaterThan(35);
    expect(orangeHue).toBeLessThan(75);
    expect(hexInput.value).toBe('#D95F02');

    // 3. Nit 6: pure white (#FFFFFF, where p + q > 1) projects cleanly to top-left (u = 0, v = 1)
    fireEvent.change(hexInput, { target: { value: '#FFFFFF' } });
    expect(Number.parseFloat(thumb?.style.left ?? '99')).toBeLessThan(1);
    expect(Number.parseFloat(thumb?.style.top ?? '99')).toBeLessThan(1);
    // Achromatic white preserves the previous hue rather than jumping to 260
    expect(Number(hueSlider.value)).toBe(orangeHue);
  });

  it('V1 fix round 3 (R3 RV-A & RV-B): controlled ColorPicker square drag keeps thumb/hue and half-typed hex drafts are preserved', () => {
    function ControlledPicker(): JSX.Element {
      const [color, setColor] = useState('#7151B8FF');
      return (
        <ColorPicker
          mode="pen"
          value={color}
          customColors={[]}
          onChange={setColor}
          onAddCustomColor={() => undefined}
          onDeleteCustomColor={() => undefined}
        />
      );
    }

    render(<ControlledPicker />);
    fireEvent.click(screen.getByRole('tab', { name: 'Custom' }));

    const hueSlider = screen.getByRole<HTMLInputElement>('slider', { name: 'Hue' });
    fireEvent.change(hueSlider, { target: { value: '200' } });
    expect(hueSlider.value).toBe('200');

    const square = screen.getByRole('group', { name: 'Lightness and chroma' });
    vi.spyOn(square, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // RV-A: dragging the square in a controlled picker must not fight the sync effect
    // (on M-ref where lastSquareHex6Ref is not set, re-projecting rounded sRGB shifts hue & thumb)
    fireEvent.pointerDown(square, { clientX: 60, clientY: 70, buttons: 1, pointerId: 1 });
    const thumb = square.querySelector('span');
    expect(thumb?.style.left).toBe('30%');
    expect(thumb?.style.top).toBe('70%');
    expect(hueSlider.value).toBe('200');

    fireEvent.pointerMove(square, { clientX: 150, clientY: 25, buttons: 1, pointerId: 1 });
    expect(thumb?.style.left).toBe('75%');
    expect(thumb?.style.top).toBe('25%');
    expect(hueSlider.value).toBe('200');

    // RV-B: half-typed hex drafts stay intact while typing; a full 6-digit hex moves thumb & hue
    const hexInput = screen.getByLabelText<HTMLInputElement>('Hex color');
    for (const partial of ['#', '#9', '#93', '#937', '#9373', '#9373D']) {
      fireEvent.change(hexInput, { target: { value: partial } });
      expect(hexInput.value).toBe(partial);
      expect(hueSlider.value).toBe('200');
    }
    fireEvent.change(hexInput, { target: { value: '#2E7D32' } });
    expect(hexInput.value).toBe('#2E7D32');
    const greenHue = Number(hueSlider.value);
    expect(greenHue).toBeGreaterThan(125);
    expect(greenHue).toBeLessThan(165);
    expect(thumb?.style.left).not.toBe('75%');
  });

  it('ruling 13 nit 27: DockPopover puck-corner control at 320pt renders accessible 44pt grid buttons', () => {
    Object.defineProperty(window, 'innerWidth', { value: 320, configurable: true });
    const onPuckCornerChange = vi.fn();
    render(
      <OverlayHost>
        <DockPopover
          open
          onClose={() => undefined}
          anchorRect={{ left: 20, top: 60, right: 64, bottom: 104, width: 44, height: 44 }}
          hand="right"
          compact
          dock="top"
          puckCorner="auto"
          onDockChange={() => undefined}
          onPuckCornerChange={onPuckCornerChange}
        />
      </OverlayHost>,
    );

    const radios = screen.getAllByRole('radio');
    // 4 dock radios + 5 puck corner radios
    expect(radios.length).toBeGreaterThanOrEqual(9);
    const cornerGroup = screen.getByRole('radiogroup', { name: 'Focus puck corner' });
    const cornerButtons = Array.from(
      cornerGroup.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
    );
    expect(cornerButtons).toHaveLength(5);
    // Ruling 6: APG roving tabindex (only selected radio has tabIndex 0)
    expect(cornerButtons.map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1]);

    // Ruling 6: ArrowRight, ArrowDown, End, Home, ArrowLeft navigate and select
    const autoBtn = screen.getByRole('radio', { name: 'Automatic' });
    fireEvent.keyDown(autoBtn, { key: 'ArrowRight' });
    expect(onPuckCornerChange).toHaveBeenLastCalledWith('topLeft');
    fireEvent.keyDown(autoBtn, { key: 'End' });
    expect(onPuckCornerChange).toHaveBeenLastCalledWith('bottomRight');
    fireEvent.keyDown(autoBtn, { key: 'ArrowLeft' });
    expect(onPuckCornerChange).toHaveBeenLastCalledWith('bottomRight');
    fireEvent.keyDown(autoBtn, { key: 'Home' });
    expect(onPuckCornerChange).toHaveBeenLastCalledWith('auto');

    fireEvent.click(screen.getByRole('radio', { name: 'Bottom left' }));
    expect(onPuckCornerChange).toHaveBeenLastCalledWith('bottomLeft');
  });
});

describe('B3-fix ToolsUiOverlay & RadialOverlay (rulings 4, 6, 8)', () => {
  it('registers UI actions, honors ctx.point for source=menu radial, and drives every overlay write path without set("presets"|"palette")', async () => {
    const handle = await createTestServices();
    const clock = createFakeClock(1000);
    const docs = createMemoryDocs();
    const kit = createModelKit(docs, clock);
    const history = createNotebookHistory<HistoryMeta>({ docs, origins: kit.model.origins });
    const toolsReg = createToolRegistry();
    toolsReg.register(BALLPOINT_ID, createBallpoint);
    toolsReg.register(FOUNTAIN_ID, createFountain);
    toolsReg.register(FINELINER_ID, createFineliner);
    toolsReg.register(HIGHLIGHTER_ID, createHighlighter);
    toolsReg.register(ERASER_ID, createEraser);
    toolsReg.register(SHAPE_ID, createShapeTool);

    let activeId: ToolId = BALLPOINT_ID;
    const listeners = new Map<string, Set<() => void>>();
    const emit = (topic: string) => {
      for (const fn of listeners.get(topic) ?? []) fn();
    };

    const installed = installTools({
      tools: {
        ...toolsReg,
        activeId: () => activeId,
        select: (id) => {
          activeId = id;
          emit('tool');
          return true;
        },
      },
      actions: handle.services.actions,
      history,
      hit: {
        strokesAt: () => [],
        strokesInRect: () => [],
        strokesTouching: () => [],
        stroke: () => null,
        itemsAt: () => [],
      },
      overlay: { element: document.createElement('div'), request: () => undefined },
      wet: { draw: () => undefined, clear: () => undefined },
      camera: {
        state: () => ({ pageId: 'p1', topPt: 0, zoom: 1, fitWidth: true }),
        zoom: () => 1,
        fitWidthZoom: () => 1,
        isFitWidth: () => true,
        minZoom: () => 0.5,
        maxZoom: () => 8,
        setZoom: () => undefined,
        zoomBy: () => undefined,
        fitWidth: () => undefined,
        panBy: () => undefined,
        restore: () => undefined,
        reveal: () => undefined,
        toClient: () => null,
        reducedMotion: true,
        subscribe: () => () => undefined,
      },
      pages: {
        list: () => [],
        record: () => null,
        indexOf: () => 0,
        currentId: () => null,
        page: () => null,
        notebook: () => null,
        bounds: () => null,
        pageAt: () => null,
        scrollToPage: () => undefined,
        invalidateBackground: () => undefined,
        itemEnv: () => null,
        edit: () => null,
        excludeFromTiles: () => () => undefined,
        hold: () => ({ ready: Promise.resolve(null), release: () => undefined }),
        subscribe: () => () => undefined,
      },
      prefs: handle.services.prefs.accessor,
      device: {
        oneFingerMode: 'scroll',
        palm: {},
        hoverPreview: true,
        handedness: 'right',
        penSeen: false,
        markPenSeen: () => undefined,
        subscribe: () => () => undefined,
        edgeProtection: 'bottom',
      },
      ids: kit.ids,
      hlc: kit.hlc,
      clock,
      strings: {
        pageUnavailable: 'Unavailable',
        undo: 'Undo',
        redo: 'Redo',
        ballpoint: 'Pen',
        none: 'None',
        zoomIn: 'Zoom in',
        zoomOut: 'Zoom out',
        zoomFit: 'Fit',
        zoom100: '100%',
        pageNext: 'Next',
        pagePrev: 'Prev',
        canvasLabel: 'Canvas',
        pageInkLabel: 'Ink',
        strokeLabel: 'Stroke',
        pageLabel: () => '1/1',
        undoAnnounce: () => 'Undid',
        redoAnnounce: () => 'Redid',
        historyTyping: 'typing',
        pen: 'Pen',
        fountain: 'Fountain',
        fineliner: 'Fineliner',
        highlighter: 'Highlighter',
        eraser: 'Eraser',
        shapes: 'Shapes',
        previousTool: 'Previous',
        toggleEraser: 'Toggle eraser',
        widthDecrease: 'Decrease',
        widthIncrease: 'Increase',
        nextPreset: 'Next',
        clearPage: 'Clear',
        eraseLabel: 'Erase',
        shapeLabel: 'Shape',
        applyPreset: (n) => `Preset ${String(n)}`,
      },
      status: { readOnly: () => false },
      emit,
      select: (id) => {
        activeId = id;
        emit('tool');
        return true;
      },
      activeId: () => activeId,
    });
    if (!installed) throw new Error('installTools returned null');

    const fakeEngine = {
      getSnapshot: (topic: string) => {
        if (topic === 'tool') return { activeId, previousId: null };
        if (topic === 'toolSettings') return installed.settings.snapshot();
        return { mounted: true, readOnly: false, localEditCount: 0, pageUnavailable: false };
      },
      subscribe: (topic: string, fn: () => void) => {
        let set = listeners.get(topic);
        if (!set) {
          set = new Set();
          listeners.set(topic, set);
        }
        set.add(fn);
        return () => {
          set.delete(fn);
        };
      },
    } as unknown as Engine;

    try {
      const { prefs, actions } = handle.services;
      // Seed 1 existing preset BEFORE spying (distinct width from default 2.0 so Save current isn't a duplicate)
      prefs.accessor.setPreset('p-seed', {
        name: 'First Pen',
        tool: TOOL.ballpoint,
        color: '#191820FF',
        width: 3,
        stabiliser: 0,
      });

      const setSpy = vi.spyOn(prefs.accessor, 'set');
      const setPresetSpy = vi.spyOn(prefs.accessor, 'setPreset');
      const deletePresetSpy = vi.spyOn(prefs.accessor, 'deletePreset');
      const setPaletteSpy = vi.spyOn(prefs.accessor, 'setPaletteColor');
      const deletePaletteSpy = vi.spyOn(prefs.accessor, 'deletePaletteColor');
      const setGestureSpy = vi.spyOn(prefs.accessor, 'setGesture');

      render(
        <ServicesProvider services={handle.services}>
          <OverlayHost>
            <ToolsUiOverlay
              engine={fakeEngine}
              notebookId="nb1"
              widthClass="regular"
              hand="right"
            />
            <RadialOverlay engine={fakeEngine} notebookId="nb1" widthClass="regular" hand="right" />
          </OverlayHost>
        </ServicesProvider>,
      );

      // Ruling 6: UI action declarations
      const uiActions = [
        ['tool.options', 'tools', null],
        ['palette.colors', 'tools', null],
        ['view.focusToggle', 'view', '.'],
        ['toolbar.dockOptions', 'view', null],
        ['palette.radial', 'tools', null],
      ] as const;
      for (const [id, group, key] of uiActions) {
        const a = actions.get(id);
        expect(a, `missing UI action ${id}`).toBeDefined();
        expect(a?.group).toBe(group);
        if (key !== null) {
          expect(a?.shortcuts?.some((s) => s.key === key && s.mod)).toBe(true);
        }
        for (const sc of a?.shortcuts ?? []) {
          expect(sc.key).not.toBe('Escape');
          expect(sc.key).not.toBe(' ');
        }
      }
      expect(actions.get('view.focusToggle')?.icon).toBe('focus-mode');

      // Ruling 8: palette.radial with source: 'menu' and a point uses ctx.point (not viewport centre)
      Object.defineProperty(window, 'innerWidth', { value: 1180, configurable: true });
      Object.defineProperty(window, 'innerHeight', { value: 820, configurable: true });
      await act(async () => {
        await actions.invoke('palette.radial', {
          screen: 'editor',
          source: 'menu',
          point: { x: 260, y: 310 },
        });
      });
      expect(toolsUiStore.getSnapshot().radial?.point).toEqual({ x: 260, y: 310 });
      act(() => {
        toolsUiStore.closeRadial();
      });

      // Open Pen options popover -> save preset, reorder preset, rename preset, delete preset,
      // add custom colour, delete custom colour
      await act(async () => {
        await actions.invoke('tool.options', {
          screen: 'editor',
          source: 'toolbar',
          point: { x: 200, y: 80 },
        });
      });

      // 1) Save preset
      fireEvent.click(screen.getByRole('button', { name: 'Save current' }));
      expect(setPresetSpy).toHaveBeenCalledTimes(1);
      const savedPresetId = setPresetSpy.mock.calls[0]?.[0];
      if (!savedPresetId) throw new Error('missing savedPresetId');

      // 2) Reorder preset (open Manage presets, Move up on the 2nd preset) -> writes ONLY moved entry's order
      fireEvent.click(screen.getByRole('button', { name: 'Manage presets' }));
      setPresetSpy.mockClear();
      const moveUpButtons = screen.getAllByRole('button', { name: 'Move up' });
      const secondMoveUp = moveUpButtons.at(-1);
      if (!secondMoveUp) throw new Error('missing Move up');
      fireEvent.click(secondMoveUp);
      expect(setPresetSpy).toHaveBeenCalledTimes(1);
      expect(setPresetSpy.mock.calls[0]?.[0]).toBe(savedPresetId);
      expect(typeof setPresetSpy.mock.calls[0]?.[2]).toBe('string');

      // 3) Rename preset via preset context menu
      act(() => {
        toolsUiStore.openPresetMenu(0, savedPresetId, {
          left: 100,
          top: 60,
          right: 144,
          bottom: 104,
          width: 44,
          height: 44,
        });
      });
      fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
      fireEvent.change(screen.getByRole('textbox', { name: 'Rename' }), {
        target: { value: 'Overlay Pen' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(setPresetSpy).toHaveBeenCalledWith(
        savedPresetId,
        expect.objectContaining({ name: 'Overlay Pen' }),
        expect.any(String),
      );

      // 4) Delete preset (re-open pen options popover -> Manage presets -> Remove)
      await act(async () => {
        await actions.invoke('tool.options', {
          screen: 'editor',
          source: 'toolbar',
          point: { x: 200, y: 80 },
        });
      });
      fireEvent.click(screen.getByRole('button', { name: 'Manage presets' }));
      const removePresetBtns = screen.getAllByRole('button', { name: 'Remove' });
      const firstRemove = removePresetBtns[0];
      if (!firstRemove) throw new Error('missing Remove');
      fireEvent.click(firstRemove);
      expect(deletePresetSpy).toHaveBeenCalled();

      // 5) Add custom colour and delete custom colour
      fireEvent.click(screen.getByRole('tab', { name: 'Custom' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save custom color' }));
      expect(setPaletteSpy).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
      expect(deletePaletteSpy).toHaveBeenCalledTimes(1);

      // 6) Shape popover: toggle Hold to snap -> setGesture called ONLY with 'snap.enabled'
      act(() => {
        toolsUiStore.openToolPopover('shape', {
          left: 100,
          top: 60,
          right: 144,
          bottom: 104,
          width: 44,
          height: 44,
        });
      });
      fireEvent.click(screen.getByRole('switch', { name: 'Hold to snap with any pen' }));
      expect(setGestureSpy).toHaveBeenCalledWith('snap.enabled', false);
      expect(setGestureSpy.mock.calls.every(([k]) => k === 'snap.enabled')).toBe(true);

      // 7) Dock popover -> writes whole prefs.toolbar
      await act(async () => {
        await actions.invoke('toolbar.dockOptions', {
          screen: 'editor',
          source: 'menu',
          point: { x: 200, y: 80 },
        });
      });
      fireEvent.click(screen.getByRole('radio', { name: 'Bottom' }));
      expect(parseToolbarPrefs(prefs.accessor.get('toolbar')).dock).toBe('bottom');

      // Ruling 4: NEVER calls set('presets', ...) or set('palette', ...)
      expect(setSpy.mock.calls.some(([k]) => k === 'presets' || k === 'palette')).toBe(false);

      // B3-fix2 nit 8: ToolsUiOverlay flushes debounced tools.state on pagehide,
      // visibilitychange (hidden), and ToolOptionsPopover close
      const flushSpy = vi.spyOn(installed.settings, 'flush');
      flushSpy.mockClear();
      window.dispatchEvent(new Event('pagehide'));
      expect(flushSpy).toHaveBeenCalledTimes(1);

      const origVis = Object.getOwnPropertyDescriptor(document, 'visibilityState');
      try {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        expect(flushSpy).toHaveBeenCalledTimes(2);
      } finally {
        if (origVis) Object.defineProperty(document, 'visibilityState', origVis);
        else delete (document as { visibilityState?: DocumentVisibilityState }).visibilityState;
      }

      // Open and close ToolOptionsPopover -> flushes tools.state
      await act(async () => {
        await actions.invoke('tool.options', {
          screen: 'editor',
          source: 'toolbar',
          point: { x: 200, y: 80 },
        });
      });
      flushSpy.mockClear();
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(flushSpy).toHaveBeenCalledTimes(1);
    } finally {
      installed.destroy();
      await handle.dispose();
    }
  });

  it('G1 ruling 9: ToolOptionsPopover uses ballpoint-pen for Ballpoint while preset Rename keeps Lucide pencil', () => {
    const { container: ballpointExpected } = render(<Icon name="ballpoint-pen" size={16} />);
    const ballpointInner = ballpointExpected.querySelector('svg')?.innerHTML;
    expect(ballpointInner).toBeTruthy();

    render(
      <OverlayHost>
        <ToolOptionsPopover
          open
          onClose={() => undefined}
          anchorRect={{ left: 100, top: 60, right: 144, bottom: 104, width: 44, height: 44 }}
          hand="right"
          compact={false}
          toolId="ballpoint"
          snapshot={{ ...DEFAULT_TOOLS_STATE, penType: 'ballpoint' }}
          snapEnabled={false}
          onPenTypeChange={() => undefined}
          onStyleChange={() => undefined}
          onEraserChange={() => undefined}
          onHighlighterStraightChange={() => undefined}
          onShapeHoldSnapChange={() => undefined}
          onShapeAngleLockChange={() => undefined}
          onSavePreset={() => undefined}
          onReorderPreset={() => undefined}
          onDeletePreset={() => undefined}
          onAddCustomColor={() => undefined}
          onDeleteCustomColor={() => undefined}
          onStartPipette={() => undefined}
          onClearPage={() => undefined}
          canClearPage={false}
        />
      </OverlayHost>,
    );

    const ballpointBtn = screen.getByRole('radio', { name: 'Ballpoint' });
    expect(ballpointBtn.querySelector('svg')?.innerHTML).toBe(ballpointInner);
  });

  it('G1 wiring fix M1 & m1: view.focusToggle uses focus-mode and RadialQuickMenu resolves pen icon by penType', () => {
    const actions = createActionRegistry();
    actions.register({
      id: 'tool.select:pen',
      group: 'tools',
      title: 'Pen',
      icon: 'pen',
      enabled: () => true,
      run: () => undefined,
    });

    const { container: bpExpected } = render(<Icon name="ballpoint-pen" size={24} />);
    const { container: flExpected } = render(<Icon name="pen-tool" size={24} />);
    const bpInner = bpExpected.querySelector('svg')?.innerHTML;
    const flInner = flExpected.querySelector('svg')?.innerHTML;
    expect(bpInner).toBeTruthy();
    expect(flInner).toBeTruthy();
    expect(bpInner).not.toBe(flInner);

    const { rerender } = render(
      <OverlayHost>
        <RadialQuickMenu
          open
          onClose={() => undefined}
          point={{ x: 400, y: 400 }}
          viewport={{ width: 1024, height: 768 }}
          slots={[{ actionId: 'tool.select:pen' }]}
          actions={actions}
          penType="ballpoint"
        />
      </OverlayHost>,
    );
    expect(screen.getByRole('menuitem', { name: 'Pen' }).querySelector('svg')?.innerHTML).toBe(
      bpInner,
    );

    rerender(
      <OverlayHost>
        <RadialQuickMenu
          open
          onClose={() => undefined}
          point={{ x: 400, y: 400 }}
          viewport={{ width: 1024, height: 768 }}
          slots={[{ actionId: 'tool.select:pen' }]}
          actions={actions}
          penType="fineliner"
        />
      </OverlayHost>,
    );
    expect(screen.getByRole('menuitem', { name: 'Pen' }).querySelector('svg')?.innerHTML).toBe(
      flInner,
    );
  });
});
