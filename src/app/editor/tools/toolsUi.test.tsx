import * as fc from 'fast-check';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TOOL } from '@/ink';
import { DEFAULT_PEN_STYLE, DEFAULT_TOOLS_STATE, parseToolbarPrefs } from '@/engine/tools/prefs';
import type { ToolSettingsSnapshot } from '@/engine/types';
import { ServicesProvider } from '@/app/services';
import { createTestServices } from '@/test/services';
import { OverlayHost } from '@/ui/overlays';
import type { ToolbarItem } from '@/ui/toolbar';
import {
  HoverPreviewRows,
  RADIAL_DIAMETER_PT,
  RADIAL_EDGE_BAND_PT,
  RadialQuickMenu,
  ToolOptionsPopover,
  ToolbarPresetsSection,
  WritingHandRows,
  applyToolbarOrder,
  placeRadial,
} from './index';

afterEach(() => {
  cleanup();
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

  it('ToolbarPresetsSection handles dock, puck corner, tool reorder/hide, preset reorder/delete, and radial slots + reset', async () => {
    const handle = await createTestServices();
    try {
      const { prefs, actions, device } = handle.services;
      const setSpy = vi.spyOn(prefs.accessor, 'set');
      const setPresetSpy = vi.spyOn(prefs.accessor, 'setPreset');
      const deletePresetSpy = vi.spyOn(prefs.accessor, 'deletePreset');

      // Seed 2 presets and 2 registered actions (leaving lasso unavailable)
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

      render(
        <ServicesProvider services={handle.services}>
          <OverlayHost>
            <ToolbarPresetsSection />
          </OverlayHost>
        </ServicesProvider>,
      );

      // Change dock to Left
      fireEvent.click(screen.getByRole('radio', { name: 'Left' }));
      expect(parseToolbarPrefs(prefs.accessor.get('toolbar')).dock).toBe('left');

      // Change puck corner to Bottom right
      fireEvent.click(screen.getByRole('radio', { name: 'Bottom right' }));
      expect(device.get('toolbar.puckCorner')).toBe('bottomRight');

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

      // Preset delete uses deletePreset, never set('presets', ...)
      const deleteButtons = screen.getAllByRole('button', { name: 'Remove' });
      const firstDelete = deleteButtons[0];
      expect(firstDelete).toBeDefined();
      if (firstDelete) fireEvent.click(firstDelete);
      expect(deletePresetSpy).toHaveBeenCalledWith('p1');
      expect(setSpy).not.toHaveBeenCalledWith('presets', expect.anything(), expect.anything());
      expect(setPresetSpy).toHaveBeenCalled();
    } finally {
      await handle.dispose();
    }
  });
});

describe('B3 ToolOptionsPopover & RadialQuickMenu', () => {
  it('Pen popover renders Color-blind safe without Okabe-Ito text, USB-C caption, and Fountain nib angle', () => {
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
          toolId="fountain"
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

    expect(screen.getByText('Velocity width active for USB-C Pencil')).toBeTruthy();
    expect(screen.getByLabelText('Nib angle')).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: 'Color-blind safe' }));
    expect(document.body.textContent).not.toContain('Okabe-Ito');
  });

  it('Shapes popover renders Hold to snap and Snap angle lock, and never renders Auto-Fill', () => {
    const onHoldSnap = vi.fn();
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

    expect(document.body.textContent).not.toContain('Auto-Fill');
    fireEvent.click(screen.getByRole('switch', { name: 'Hold to snap with any pen' }));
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
});
